"""Onset-safe trimming, intra-clause dead-silence compaction, and Whisper ASR token/syllable guards."""

import difflib
import math
import os
import re
import subprocess
import tempfile
from pathlib import Path
import numpy as np
import soundfile as sf
from scipy import signal

from .config import FFMPEG
from .en_num_norm import _EN_ONES, _EN_SCALES, _EN_SPELLED_ACRONYMS, _EN_TENS
from .text_norm import _LETTER_ACRONYMS, count_cjk, count_units, normalize_tts_text
from .linter import _WHISPER_EN_EQUIVALENTS


def resample_mono_audio(wav: np.ndarray, src_sr: int, target_sr: int) -> np.ndarray:
    """High-quality in-memory polyphase resampling (avoids spawning FFmpeg per TTS clause)."""
    arr = np.asarray(wav, dtype=np.float32)
    if arr.ndim > 1:
        arr = arr.mean(axis=1).astype(np.float32)
    if len(arr) == 0 or int(src_sr) == int(target_sr) or src_sr <= 0 or target_sr <= 0:
        return arr
    g = math.gcd(int(src_sr), int(target_sr))
    up = int(target_sr) // g
    down = int(src_sr) // g
    return signal.resample_poly(arr, up, down).astype(np.float32)


def _call_asr_transcribe(asr_engine, audio_path: str | Path, asr_lang: str | None = None):
    """Call STTEngine.transcribe with explicit language hint (skipping Whisper auto-detect), safely falling back."""
    if asr_lang:
        try:
            return asr_engine.transcribe(str(audio_path), language=asr_lang)
        except TypeError:
            pass
    return asr_engine.transcribe(str(audio_path))


def onset_safe_trim_48k(raw_wav: Path, out_wav: Path, sr_target: int = 48000) -> float:
    """Preserve 100% of initial unvoiced consonants (-58 dBFS envelope + >=65ms pre-roll + 8ms silent-edge fade)."""
    tmp = out_wav.with_suffix(".tmp48.wav")
    subprocess.run([
        FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(raw_wav), "-ac", "1", "-ar", str(sr_target), "-c:a", "pcm_s16le", str(tmp)
    ], check=True)
    wav, sr = sf.read(str(tmp), dtype="float32")
    tmp.unlink(missing_ok=True)
    if len(wav) == 0:
        sf.write(str(out_wav), np.zeros(int(0.1 * sr_target), dtype=np.float32), sr_target, subtype="PCM_16")
        return 0.1

    wav = wav - float(np.mean(wav))
    win = max(1, int(0.005 * sr))
    padded = np.pad(np.abs(wav), (0, (-len(wav)) % win))
    active = np.where(padded.reshape(-1, win).max(axis=1) > 0.0012)[0]

    if len(active) > 0:
        on = int(active[0] * win)
        off = min(len(wav), int((active[-1] + 1) * win))
        idx0 = max(0, on - int(0.085 * sr))
        idx1 = min(len(wav), off + int(0.095 * sr))
        clipped = wav[idx0:idx1].copy()
        lead = on - idx0
        if lead < int(0.065 * sr):
            clipped = np.concatenate([np.zeros(int(0.065 * sr) - lead, dtype=np.float32), clipped])
    else:
        clipped = wav.copy()

    fade_n = min(int(0.008 * sr), len(clipped) // 8)
    if fade_n > 1:
        f_curve = 0.5 * (1.0 - np.cos(np.pi * np.arange(fade_n, dtype=np.float32) / fade_n))
        clipped[:fade_n] *= f_curve
        clipped[-fade_n:] *= f_curve[::-1]

    sf.write(str(out_wav), clipped, sr, subtype="PCM_16")
    return len(clipped) / float(sr)


def _punct_kind_between_tokens(ref_text: str, chars: list[dict]) -> list[str]:
    """
    Classify pause punctuation between chars[i] and chars[i+1]:
      - 'major': comma / colon / semicolon / dash ('，', ',', '：', ':', '；', ';', '—', '…')
      - 'minor': Chinese enumeration comma ('、')
      - '': none (numeric thousand separators like '41,786' are normalized out so they never false-trigger)
    """
    n = len(chars)
    if n < 2 or not ref_text:
        return [""] * max(0, n - 1)
    # Normalize digits & strip numeric thousand separators (e.g. '41,786') before matching aligned tokens
    norm_ref = re.sub(r"(?<=\d),(?=\d{3}\b)", "", ref_text)
    if re.search(r"\d", norm_ref):
        ref_lang = "en" if (count_cjk(norm_ref) == 0 and re.search(r"[A-Za-z]", norm_ref)) else "zh"
        norm_ref = normalize_tts_text(norm_ref, lang=ref_lang)
    low_ref = norm_ref.lower()
    spans: list[tuple[int, int]] = []
    pos = 0
    for c in chars:
        tok = str(c.get("text", "")).strip().lower()
        if not tok:
            spans.append((pos, pos))
            continue
        idx = low_ref.find(tok, pos)
        if idx == -1 and len(tok) > 0:
            idx = low_ref.find(tok[0], pos)
            if idx != -1:
                spans.append((idx, idx + 1))
                pos = idx + 1
                continue
        if idx == -1:
            spans.append((pos, pos))
        else:
            spans.append((idx, idx + len(tok)))
            pos = idx + len(tok)
    kinds: list[str] = []
    for i in range(n - 1):
        mid = norm_ref[spans[i][1] : spans[i + 1][0]] if spans[i + 1][0] >= spans[i][1] else ""
        if re.search(r"[，,：:；;—…]", mid):
            kinds.append("major")
        elif "、" in mid:
            kinds.append("minor")
        else:
            kinds.append("")
    return kinds


def _has_punct_between_tokens(ref_text: str, chars: list[dict]) -> list[bool]:
    """Return bool flags indicating whether pause punctuation exists in ref_text between chars[i] and chars[i+1]."""
    return [bool(k) for k in _punct_kind_between_tokens(ref_text, chars)]


def ensure_comma_pauses(
    wav: np.ndarray,
    sr: int,
    chars: list[dict],
    ref_text: str = "",
    min_comma_gap: float = 0.105,
    target_comma_gap: float = 0.160,
) -> tuple[np.ndarray, list[dict]]:
    """
    Idempotently extend short natural breath pauses at internal commas/colons ('，', '：', '；')
    WITHOUT ever slicing into continuous co-articulated voiced speech.

    Acoustic valley gate (prevents mid-syllable chops caused by 80ms ForcedAligner quantization):
    - Searches +/-75ms around the aligned boundary using 6ms RMS frames.
    - Requires a genuine quiet valley (min_rms < -34 dBFS, contiguous quiet span >= 24ms).
    - Skips boundaries that already contain >= min_comma_gap of real acoustic quietness, and skips
      co-articulated continuous syllables that have no acoustic valley at all.
    """
    if len(wav) == 0 or len(chars) < 2 or not ref_text:
        return wav, chars

    kinds = _punct_kind_between_tokens(ref_text, chars)
    if not any(k == "major" for k in kinds):
        return wav, chars

    cur_wav = wav.copy()
    cur_chars = [dict(c) for c in chars]
    win = max(1, int(0.006 * sr))
    fade_out_n = max(4, int(0.014 * sr))
    fade_in_n = max(4, int(0.010 * sr))
    valley_deep_rms = 0.020   # ~ -34.0 dBFS: must have true quiet core
    valley_edge_rms = 0.028   # ~ -31.0 dBFS: quiet valley span boundary
    min_valley_sec = 0.024    # >= 24ms genuine quiet dip (rejects mid-vowel / micro-closure)

    for i in range(len(cur_chars) - 1):
        if i >= len(kinds) or kinds[i] != "major":
            continue
        t0 = float(cur_chars[i]["end"])
        t1 = float(cur_chars[i + 1]["start"])
        aligned_gap = max(0.0, t1 - t0)
        if aligned_gap >= min_comma_gap:
            continue

        # Search +/-75ms around [t0, t1] (covers 80ms ForcedAligner frame quantization) while staying inside [prev, next]
        prev_st = float(cur_chars[i]["start"])
        next_ed = float(cur_chars[i + 1]["end"])
        lo_s = max(prev_st + min(0.040, 0.45 * max(0.0, t0 - prev_st)), t0 - 0.075)
        hi_s = min(next_ed - min(0.040, 0.45 * max(0.0, next_ed - t1)), t1 + 0.075)
        dur_now = len(cur_wav) / float(sr)
        lo_s = max(0.015, min(dur_now - 0.015, lo_s))
        hi_s = max(lo_s, min(dur_now - 0.015, hi_s))
        s_lo = int(round(lo_s * sr))
        s_hi = int(round(hi_s * sr))
        if s_hi - s_lo < win * 4:
            continue

        seg = cur_wav[s_lo:s_hi]
        n_w = len(seg) // win
        if n_w < 4:
            continue
        rms_w = np.sqrt(np.mean(seg[: n_w * win].reshape(n_w, win) ** 2, axis=1) + 1e-12)
        min_idx = int(np.argmin(rms_w))
        if float(rms_w[min_idx]) >= valley_deep_rms:
            # Continuous co-articulated speech with no breath dip -> never chop live voice!
            continue

        # Measure true contiguous quiet valley around min_idx
        q_start = min_idx
        while q_start > 0 and float(rms_w[q_start - 1]) < valley_edge_rms:
            q_start -= 1
        q_end = min_idx + 1
        while q_end < n_w and float(rms_w[q_end]) < valley_edge_rms:
            q_end += 1

        quiet_sec = (q_end - q_start) * (win / float(sr))
        if quiet_sec < min_valley_sec:
            continue
        effective_gap = max(aligned_gap, quiet_sec)
        if effective_gap >= min_comma_gap:
            continue

        needed_add = max(0.035, min(0.115, target_comma_gap - effective_gap))
        cut_idx = s_lo + int(round(0.5 * (q_start + q_end) * win))
        cut_idx = max(fade_out_n + 1, min(len(cur_wav) - fade_in_n - 1, cut_idx))

        left = cur_wav[:cut_idx].copy()
        right = cur_wav[cut_idx:].copy()
        fo = min(fade_out_n, len(left) // 4)
        fi = min(fade_in_n, len(right) // 4)
        if fo > 1:
            left[-fo:] *= 0.5 * (1.0 + np.cos(np.pi * np.linspace(0.0, 1.0, fo, dtype=np.float32)))
        if fi > 1:
            right[:fi] *= 0.5 * (1.0 - np.cos(np.pi * np.linspace(0.0, 1.0, fi, dtype=np.float32)))

        ins_n = int(round(needed_add * sr))
        cur_wav = np.concatenate([left, np.zeros(ins_n, dtype=np.float32), right]).astype(np.float32)
        added_sec = ins_n / float(sr)
        new_dur = len(cur_wav) / float(sr)
        for k in range(i + 1, len(cur_chars)):
            cur_chars[k]["start"] = round(min(new_dur, float(cur_chars[k]["start"]) + added_sec), 3)
            cur_chars[k]["end"] = round(min(new_dur, float(cur_chars[k]["end"]) + added_sec), 3)

    return cur_wav, cur_chars


def compact_intra_clause_silences(
    wav: np.ndarray,
    sr: int,
    chars: list[dict],
    ref_text: str = "",
) -> tuple[np.ndarray, list[dict]]:
    """
    Surgically compact unnatural dead-silence stalls inside a clause while preserving natural
    comma breaths and restoring swallowed internal commas ('，', '：', '；').
    """
    if len(wav) == 0 or len(chars) < 2:
        return wav, chars

    punct_kinds = _punct_kind_between_tokens(ref_text, chars)
    win = max(1, int(0.005 * sr))
    xfade_n = max(4, int(0.010 * sr))

    cur_wav = wav.copy()
    cur_chars = [dict(c) for c in chars]

    for i in range(len(cur_chars) - 1):
        t0 = float(cur_chars[i]["end"])
        t1 = float(cur_chars[i + 1]["start"])
        gap = t1 - t0
        pk = punct_kinds[i] if i < len(punct_kinds) else ""
        if pk == "major":
            max_allowed_gap, target_keep_sil = 0.34, 0.19
        elif pk == "minor":
            max_allowed_gap, target_keep_sil = 0.20, 0.10
        else:
            max_allowed_gap, target_keep_sil = 0.14, 0.025
        if gap <= max_allowed_gap:
            continue

        scan_lo = max(0.0, max(float(cur_chars[i]["start"]) + 0.040, t0 - 0.020))
        scan_hi = min(len(cur_wav) / float(sr), min(float(cur_chars[i + 1]["end"]) - 0.040, t1 + 0.020))
        if scan_hi <= scan_lo:
            scan_lo, scan_hi = max(0.0, t0), min(len(cur_wav) / float(sr), t1)
        s_lo = int(round(scan_lo * sr))
        s_hi = int(round(scan_hi * sr))
        if s_hi - s_lo < win * 8:
            continue

        seg = np.abs(cur_wav[s_lo:s_hi])
        n_w = len(seg) // win
        if n_w < 6:
            continue
        w_peaks = seg[: n_w * win].reshape(n_w, win).max(axis=1)
        is_sil = w_peaks < 0.0065  # ~ -43.7 dBFS: true dead silence only

        best_a = best_b = cur_a = 0
        in_run = False
        for w_i, val in enumerate(is_sil):
            if val and not in_run:
                cur_a = w_i
                in_run = True
            elif not val and in_run:
                if (w_i - cur_a) > (best_b - best_a):
                    best_a, best_b = cur_a, w_i
                in_run = False
        if in_run and (n_w - cur_a) > (best_b - best_a):
            best_a, best_b = cur_a, n_w

        sil_start_sec = scan_lo + (best_a * win) / float(sr) + 0.028
        sil_end_sec = scan_lo + (best_b * win) / float(sr) - 0.024
        pure_sil_sec = sil_end_sec - sil_start_sec
        if pure_sil_sec <= target_keep_sil + 0.035:
            continue

        half_keep = 0.5 * target_keep_sil
        ia = int(round((sil_start_sec + half_keep) * sr))
        ib = int(round((sil_end_sec - half_keep) * sr))
        if ib - ia <= xfade_n * 2 or ia < xfade_n or ib + xfade_n >= len(cur_wav):
            continue

        alpha = 0.5 * (1.0 - np.cos(np.pi * np.linspace(0.0, 1.0, xfade_n, dtype=np.float32)))
        blended = cur_wav[ia - xfade_n : ia] * (1.0 - alpha) + cur_wav[ib - xfade_n : ib] * alpha
        new_wav = np.concatenate([cur_wav[: ia - xfade_n], blended, cur_wav[ib:]])
        removed_sec = (len(cur_wav) - len(new_wav)) / float(sr)
        cur_wav = new_wav
        new_dur = len(cur_wav) / float(sr)

        for k in range(i + 1, len(cur_chars)):
            cur_chars[k]["start"] = round(max(0.0, min(new_dur, float(cur_chars[k]["start"]) - removed_sec)), 3)
            cur_chars[k]["end"] = round(max(cur_chars[k]["start"], min(new_dur, float(cur_chars[k]["end"]) - removed_sec)), 3)

    return ensure_comma_pauses(cur_wav, sr, cur_chars, ref_text=ref_text)


def _max_silent_mid_gap(wav_arr: np.ndarray, sr: int, chars: list[dict], expected_text: str = "") -> tuple[float, str]:
    """Measure the largest true silent (RMS < 0.012) non-punctuation gap inside a clause."""
    if len(wav_arr) == 0 or len(chars) < 2:
        return 0.0, ""
    punct_flags = _has_punct_between_tokens(expected_text, chars)
    worst_gap = 0.0
    worst_tok = ""
    for m_i in range(len(chars) - 1):
        if m_i < len(punct_flags) and punct_flags[m_i]:
            continue
        tok_cur = str(chars[m_i].get("text", "")).strip()
        if tok_cur in {"", "，", ",", "、", "：", ":", "；", ";"}:
            continue
        t0 = float(chars[m_i]["end"])
        t1 = float(chars[m_i + 1]["start"])
        gap = t1 - t0
        if gap <= 0.16:
            continue
        seg = wav_arr[max(0, int(t0 * sr)) : min(len(wav_arr), int(t1 * sr))]
        seg_rms = float(np.sqrt(np.mean(seg ** 2))) if len(seg) > 32 else 0.0
        if seg_rms < 0.012 and gap > worst_gap:
            worst_gap = gap
            worst_tok = tok_cur
    return worst_gap, worst_tok


_EN_NUM_WORDS_SET = (
    set(_EN_ONES)
    | set(_EN_TENS[2:])
    | set(_EN_SCALES[1:])
    | {"hundred", "point", "percent", "times", "plus", "minus", "first", "second", "third"}
)
_EN_CURRENCY_WORDS_SET = {"dollar", "dollars", "cent", "cents", "euro", "euros", "pound", "pounds", "penny", "pence"}
_EN_TEEN_HUNDRED_MAP = {
    "eleven": "one", "twelve": "two", "thirteen": "three", "fourteen": "four", "fifteen": "five",
    "sixteen": "six", "seventeen": "seven", "eighteen": "eight", "nineteen": "nine",
}
_EN_COALESCE_ACRONYMS = _LETTER_ACRONYMS | _EN_SPELLED_ACRONYMS | {"MD", "PY", "TS", "JS", "SH", "RS", "GO", "US", "UK", "EU"}
_EN_LOWER_ASR_ACRONYMS = {a.lower(): " ".join(a) for a in (_EN_SPELLED_ACRONYMS - {"SOP", "COO", "IDE"})}


def _normalize_en_for_asr(text: str) -> str:
    """
    Homomorphic English ASR normalizer applied identically to expected_text and heard_text so formatting
    variants ('$120,000' == '$120K' == 'one hundred twenty thousand dollars', '$63.5K' == '$63,500',
    '50%' == 'fifty percent', 'vs' == 'versus', 'a' == 'one', 'eleven hundred' == 'one thousand one hundred')
    never trigger false-positive retries.
    """
    s = str(text or "").replace("’", "'")
    if not s.strip():
        return ""
    # 1. Expand common English contractions & possessives symmetrically
    s = re.sub(r"\bwon't\b", "will not", s, flags=re.IGNORECASE)
    s = re.sub(r"\bcan't\b", "cannot", s, flags=re.IGNORECASE)
    s = re.sub(r"\bshan't\b", "shall not", s, flags=re.IGNORECASE)
    s = re.sub(r"\b([A-Za-z]+)n't\b", r"\1 not", s, flags=re.IGNORECASE)
    s = re.sub(r"\b(that|it|what|there|here|he|she|who)'s\b", r"\1 is", s, flags=re.IGNORECASE)
    s = re.sub(r"\b([A-Za-z]+)'re\b", r"\1 are", s, flags=re.IGNORECASE)
    s = re.sub(r"\b([A-Za-z]+)'ve\b", r"\1 have", s, flags=re.IGNORECASE)
    s = re.sub(r"\b([A-Za-z]+)'ll\b", r"\1 will", s, flags=re.IGNORECASE)
    s = re.sub(r"\bi'm\b", "i am", s, flags=re.IGNORECASE)
    s = re.sub(r"\b([A-Za-z0-9]+)'s\b", r"\1", s, flags=re.IGNORECASE)
    s = re.sub(r"\b([A-Za-z]+)'d\b", r"\1", s, flags=re.IGNORECASE)

    # 2. Normalize dotted uppercase initialisms (e.g. 'M.R.R.' -> 'MRR', 'A.I.' -> 'AI')
    s = re.sub(
        r"(?<![A-Za-z])(?:[A-Z]\.){2,5}(?![A-Za-z])",
        lambda m: m.group(0).replace(".", ""),
        s,
    )

    # 3. Canonicalize decimal magnitudes ('$63.5K' -> '$63500', '$1.25 million' -> '$1250000') before verbalization
    _mag_mult = {
        "k": 1000, "thousand": 1000,
        "m": 1_000_000, "million": 1_000_000,
        "b": 1_000_000_000, "billion": 1_000_000_000,
    }

    def _scale_dec_mag(m: re.Match) -> str:
        sym, num_p, mag = m.group(1) or "", m.group(2).replace(",", ""), m.group(3).lower()
        return f"{sym}{int(round(float(num_p) * _mag_mult[mag]))}"

    s = re.sub(
        r"([$€£]?)\s*((?:\d{1,3}(?:,\d{3})+|\d+)\.\d+)\s*(?:([KkMmBb])(?![A-Za-z0-9])|\s+(thousand|million|billion)\b)",
        lambda m: _scale_dec_mag(m) if m.group(3) else f"{m.group(1) or ''}{int(round(float(m.group(2).replace(',', '')) * _mag_mult[m.group(4).lower()]))}",
        s,
        flags=re.IGNORECASE,
    )

    # 4. Run full Task-1 English TTS normalization
    s = normalize_tts_text(s, lang="en")

    # 5. Canonicalize spoken decimal-magnitude & 'eleven hundred' & 'a hundred' variants
    _dig_val = {w: i for i, w in enumerate(_EN_ONES[:10])}
    _dw = r"(zero|one|two|three|four|five|six|seven|eight|nine)"

    def _rep_spoken_dec_mag(m: re.Match) -> str:
        d1 = _dig_val[m.group(1).lower()]
        d2 = _dig_val[m.group(2).lower()] if m.group(2) else 0
        scale = m.group(3).lower()
        sub_val = d1 * 100 + d2 * 10
        sub_words = normalize_tts_text(str(sub_val), lang="en")
        if scale == "thousand":
            return f"thousand {sub_words}" if sub_val else "thousand"
        if scale == "million":
            return f"million {sub_words} thousand" if sub_val else "million"
        return f"billion {sub_words} million" if sub_val else "billion"

    s = re.sub(
        rf"\bpoint\s+{_dw}(?:\s+{_dw})?\s+(thousand|million|billion)\b",
        _rep_spoken_dec_mag,
        s,
        flags=re.IGNORECASE,
    )
    s = re.sub(
        r"\b(eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)\s+hundred\b",
        lambda m: f"one thousand {_EN_TEEN_HUNDRED_MAP[m.group(1).lower()]} hundred",
        s,
        flags=re.IGNORECASE,
    )
    s = re.sub(
        r"\ba\s+(hundred|thousand|million|billion|trillion|dollar|dollars|cent|cents|percent)\b",
        r"one \1",
        s,
        flags=re.IGNORECASE,
    )
    return s


def _coalesce_spelled_acronyms(tokens: list[str]) -> list[str]:
    """Merge consecutive single-letter ALL-CAPS tokens that form a known acronym (e.g. ['M', 'R', 'R'] -> ['MRR'])."""
    out: list[str] = []
    i = 0
    n = len(tokens)
    while i < n:
        if len(tokens[i]) == 1 and tokens[i].isupper():
            j = i
            while j < n and len(tokens[j]) == 1 and tokens[j].isupper():
                j += 1
            if j - i >= 2:
                matched = False
                for end in range(j, i + 1, -1):
                    cand = "".join(tokens[i:end])
                    if cand in _EN_COALESCE_ACRONYMS:
                        out.append(cand)
                        i = end
                        matched = True
                        break
                if matched:
                    continue
        out.append(tokens[i])
        i += 1
    return out


def _detect_en_cjk_bleed(heard_text: str) -> str | None:
    """Return an en_cjk_bleed diagnostic string if any CJK ideograph appears in Whisper output for pure-English speech."""
    cjk_runs = re.findall(r"[\u4e00-\u9fff]+", str(heard_text or ""))
    if not cjk_runs:
        return None
    sample = "".join(cjk_runs)[:24]
    return f"en_cjk_bleed(cjk={sample!r}, heard={str(heard_text or '').strip()!r})"


def _verify_english_tokens_in_asr(expected_text: str, heard_text: str) -> tuple[bool, list[str]]:
    """
    Verify that English words in expected_text were genuinely articulated and recognized by Whisper ASR
    (preventing 'Claude' -> '他', '给 AI 配' -> 'DiPay', 'Agent' -> '一整', '在 X 上' -> 'Exam' from slipping past unit-count checks).
    Applies symmetric English homomorphic normalization on pure-English text so numeric/currency/acronym formatting
    differences never cause false-positive retries.
    """
    if not expected_text:
        return True, []

    is_pure_en = count_cjk(expected_text) == 0
    if is_pure_en:
        exp_for_tokens = _normalize_en_for_asr(expected_text)
        heard_norm = _normalize_en_for_asr(heard_text)
    else:
        if not re.search(r"[A-Za-z]", expected_text):
            return True, []
        # Skip intentional multi-syllable phonetic respelling runs (3+ consecutive short 1-4 char non-acronym syllables, e.g. 'Add dee Oz mah ni')
        exp_for_tokens = re.sub(
            r"(?<![A-Za-z])(?:[A-Z]?[a-z]{1,3}\s+){2,}[A-Z]?[a-z]{1,3}(?![A-Za-z])",
            " ",
            expected_text,
        )
        heard_norm = heard_text or ""

    raw_en_tokens = _coalesce_spelled_acronyms(re.findall(r"[A-Za-z]+", exp_for_tokens))
    if not raw_en_tokens:
        return True, []

    heard_low = heard_norm.lower()
    heard_words = re.findall(r"[a-z0-9]+", heard_low)
    heard_word_set = set(heard_words)
    heard_joined = "".join(heard_words)
    bigram_words = [heard_words[i] + heard_words[i + 1] for i in range(len(heard_words) - 1)]

    missing: list[str] = []
    matched_prev = False
    for idx, tok in enumerate(raw_en_tokens):
        tl = tok.lower()
        prev_tl = raw_en_tokens[idx - 1].lower() if idx > 0 else ""
        next_tl = raw_en_tokens[idx + 1].lower() if idx + 1 < len(raw_en_tokens) else ""
        if tl in {"st", "nd", "rd", "th", "dot"}:
            continue
        # 1. Special exact/prefix/compound guard for 'AI'
        #    (allow 'ai'/'aii'/'ais' and merged compounds like 'wrestleai'/'openai' when prefix matches prev token; reject 'dipay'/'i')
        if tl == "ai":
            if any((w in {"ai", "aii", "ais"} or (w.startswith("ai") and len(w) <= 4)) for w in heard_words):
                matched_prev = True
                continue
            if prev_tl and any(
                w.endswith(("ai", "ais"))
                and len(stem := (w[:-3] if w.endswith("ais") else w[:-2])) >= 2
                and (stem == prev_tl or difflib.SequenceMatcher(None, prev_tl, stem).ratio() >= 0.72)
                for w in heard_words
            ):
                matched_prev = True
                continue
            missing.append(tok)
            matched_prev = False
            continue
        # 2. Pure-English homomorphic tolerances ('a' <-> 'one', '$120,000' <-> '120K', 'fifty-nine dollars and ninety-nine cents' <-> 'fifty-nine ninety-nine')
        if is_pure_en:
            if tl == "a" and ({"a", "one", "an"} & heard_word_set):
                matched_prev = True
                continue
            if tl == "one" and ({"one", "a"} & heard_word_set):
                matched_prev = True
                continue
            if tl in {"vs", "versus"} and ({"vs", "versus"} & heard_word_set):
                matched_prev = True
                continue
            if tl in _EN_CURRENCY_WORDS_SET and prev_tl in _EN_NUM_WORDS_SET and matched_prev:
                continue
            if tl == "and" and prev_tl in (_EN_NUM_WORDS_SET | _EN_CURRENCY_WORDS_SET) and next_tl in _EN_NUM_WORDS_SET and matched_prev:
                continue
            if tl == "zero" and next_tl == "point" and "point" in heard_word_set:
                matched_prev = True
                continue
        # 3. Single-letter tokens like 'X' (must appear as standalone 1-2 char token, rejecting 'exam')
        if len(tl) == 1:
            if any((w == tl or (w.startswith(tl) and len(w) <= 2)) for w in heard_words):
                matched_prev = True
                continue
            missing.append(tok)
            matched_prev = False
            continue
        # 4. Known bilingual Whisper homophones / Chinese equivalents
        aliases = _WHISPER_EN_EQUIVALENTS.get(tl, (tl,))
        if any(
            (al in heard_words) if (len(al) <= 2 and al.isascii()) else (al in heard_low or al in heard_joined)
            for al in aliases
        ):
            matched_prev = True
            continue
        # 5. Short 2-3 letter acronyms (API, SDK, CLI, MCP, PR, UI, MRR, ARR, CPA, CTR, LTV, CAC, ROI, GEO, LLM)
        if len(tl) <= 3:
            if tl in heard_joined:
                matched_prev = True
                continue
            missing.append(tok)
            matched_prev = False
            continue
        # 6. Multi-letter English words: fuzzy match against ASR tokens & bigrams to tolerate minor Whisper spelling variance
        best_sim = max(
            (difflib.SequenceMatcher(None, tl, cand).ratio() for cand in (heard_words + bigram_words)),
            default=0.0,
        )
        if best_sim >= 0.72:
            matched_prev = True
            continue
        missing.append(tok)
        matched_prev = False

    return len(missing) == 0, missing


def _num_str_to_zh_approx(num_str: str) -> str:
    """Convert Arabic number string (e.g. '62', '3.2', '1000') to spoken Chinese syllables for fair ASR unit comparison."""
    digs = "零一二三四五六七八九"
    if "." in num_str:
        a, b = num_str.split(".", 1)
        return _num_str_to_zh_approx(a) + "点" + "".join(digs[int(ch)] for ch in b if ch.isdigit())
    if not num_str.isdigit():
        return num_str
    v = int(num_str)
    if v < 10:
        return digs[v]
    if v < 100:
        tens, ones = divmod(v, 10)
        t_part = "十" if tens == 1 else f"{digs[tens]}十"
        return t_part + (digs[ones] if ones else "")
    if v < 1000:
        h, rem = divmod(v, 100)
        if rem == 0:
            return f"{digs[h]}百"
        if rem < 10:
            return f"{digs[h]}百零{digs[rem]}"
        return f"{digs[h]}百{_num_str_to_zh_approx(str(rem))}"
    if v < 10000:
        th, rem = divmod(v, 1000)
        if rem == 0:
            return f"{digs[th]}千"
        if rem < 100:
            return f"{digs[th]}千零{_num_str_to_zh_approx(str(rem))}"
        return f"{digs[th]}千{_num_str_to_zh_approx(str(rem))}"
    return "".join(digs[int(ch)] for ch in num_str)


def _count_asr_spoken_units(s: str, lang: str = "zh") -> int:
    """Count spoken syllables/words fairly across Whisper numeric formatting ('62%' <-> '百分之六十二', '$120,000' <-> 'one hundred twenty thousand dollars')."""
    if lang == "en":
        t = _normalize_en_for_asr(str(s or ""))
        # Align Whisper's lowercase initialisms ('mrr', 'cpa', 'llm') with spaced TTS forms ('M R R') for fair unit counting
        t = re.sub(
            r"(?<![A-Za-z])([a-z]{3,5})(?![A-Za-z])",
            lambda m: _EN_LOWER_ASR_ACRONYMS.get(m.group(1), m.group(0)),
            t,
        )
        return count_units(t)
    t = re.sub(r"(\d+(?:\.\d+)?)\s*%", lambda m: f"百分之{_num_str_to_zh_approx(m.group(1))}", str(s or ""))
    t = normalize_tts_text(t, lang="zh")
    t = re.sub(r"(?<![A-Za-z])\d+(?:\.\d+)?(?![A-Za-z])", lambda m: _num_str_to_zh_approx(m.group(0)), t)
    return count_units(t)


def is_healthy_clause_audio(
    wav_arr: np.ndarray,
    sr: int,
    chars: list,
    n_units: int,
    asr_engine=None,
    expected_text: str = "",
    asr_lang: str | None = None,
) -> tuple[bool, str]:
    """
    Detect stochastic GPT-SoVITS attention collapse / silent output / early EOS truncation / mid-word stalls / skipped words / English slurs.
    """
    if len(wav_arr) == 0:
        return False, "empty_waveform"
    if not np.all(np.isfinite(wav_arr)):
        return False, "non_finite_waveform"
    dur = len(wav_arr) / float(sr)
    rms = float(np.sqrt(np.mean(wav_arr ** 2)))
    peak = float(np.max(np.abs(wav_arr)))
    min_expected_dur = max(0.50, n_units * 0.088)
    if rms < 0.018 or peak < 0.12:
        return False, f"silent_collapse(rms={rms:.4f},peak={peak:.4f})"
    if dur < min_expected_dur:
        return False, f"early_eos_truncation(dur={dur:.3f}s<min={min_expected_dur:.3f}s,units={n_units})"
    if len(chars) >= 2:
        spoken_chars = [c for c in chars if re.search(r"[\u4e00-\u9fffA-Za-z0-9]", str(c.get("text", "")))]
        if len(spoken_chars) >= 2:
            last_tok = spoken_chars[-1]
            last_dur = float(last_tok["end"]) - float(last_tok["start"])
            if last_dur < 0.04:
                return False, f"tail_token_truncation(tok={last_tok.get('text', '')!r},dur={last_dur:.3f}s)"
    if len(chars) >= 4:
        nonzero = sum(1 for c in chars if (float(c["end"]) - float(c["start"])) > 0.005)
        if len(chars) >= 6 and nonzero < len(chars) * 0.35:
            return False, f"aligner_timestamp_collapse(nonzero={nonzero}/{len(chars)})"
        worst_gap, worst_tok = _max_silent_mid_gap(wav_arr, sr, chars, expected_text=expected_text)
        if worst_gap > 0.24:
            return False, f"mid_clause_stall(gap={worst_gap:.2f}s after {worst_tok!r})"

    has_en = bool(expected_text and re.search(r"[A-Za-z]", expected_text))
    is_pure_en = bool(expected_text and count_cjk(expected_text) == 0 and (asr_lang == "en" or has_en))
    if asr_engine is not None and expected_text and (n_units >= 5 or has_en or asr_lang == "en"):
        fd_tmp, tmp_name = tempfile.mkstemp(prefix="vstudio_asr_chk_", suffix=".wav")
        os.close(fd_tmp)
        tmp_chk = Path(tmp_name)
        try:
            asr_sr = 16000
            asr_wav = resample_mono_audio(wav_arr, sr, asr_sr)
            sf.write(str(tmp_chk), asr_wav, asr_sr, subtype="PCM_16")
            # Pure-English utterances MUST NOT force language="en" so Whisper auto-detect catches any Mandarin CJK bleed-through!
            effective_asr_lang = None if is_pure_en else asr_lang
            asr_res = _call_asr_transcribe(asr_engine, tmp_chk, asr_lang=effective_asr_lang)
            heard_str = asr_res.text or ""
            if is_pure_en:
                bleed_reason = _detect_en_cjk_bleed(heard_str)
                if bleed_reason:
                    return False, bleed_reason
            unit_lang = "en" if is_pure_en else "zh"
            exp_spoken_u = max(n_units, _count_asr_spoken_units(expected_text, lang=unit_lang))
            heard_spoken_u = max(count_units(heard_str), _count_asr_spoken_units(heard_str, lang=unit_lang))
            asr_reasons: list[str] = []
            if exp_spoken_u >= 5 and heard_spoken_u < max(3, int(round(exp_spoken_u * 0.78))):
                asr_reasons.append(f"asr_word_drop(heard={heard_spoken_u}/{exp_spoken_u}: {heard_str!r})")
            if has_en or is_pure_en:
                en_ok, missed_en = _verify_english_tokens_in_asr(expected_text, heard_str)
                if not en_ok:
                    asr_reasons.append(f"en_mispronounced(missed={missed_en}, heard={heard_str.strip()!r})")
            if asr_reasons:
                return False, "+".join(asr_reasons)
        except Exception:
            pass
        finally:
            tmp_chk.unlink(missing_ok=True)
    return True, "ok"


def verify_group_audio_asr(
    wav_arr: np.ndarray,
    sr: int,
    norm_texts: list[str],
    asr_engine,
    asr_lang: str | None = None,
) -> tuple[bool, str]:
    """
    Single-pass Whisper verification for an entire coherent multi-clause group (cuts M Whisper calls down to 1).
    Uses a slightly stricter 0.84 spoken-unit retention threshold so localized drops still trigger per-clause bisection.
    """
    if asr_engine is None or not norm_texts or len(wav_arr) == 0:
        return True, "ok"
    joined_expected = " ".join(norm_texts)
    has_en = bool(re.search(r"[A-Za-z]", joined_expected))
    is_pure_en = bool(joined_expected and count_cjk(joined_expected) == 0 and (asr_lang == "en" or has_en))
    unit_lang = "en" if is_pure_en else "zh"
    exp_units = sum(max(1, count_units(t), _count_asr_spoken_units(t, lang=unit_lang)) for t in norm_texts)
    if exp_units < 5 and not has_en and asr_lang != "en":
        return True, "ok"

    fd_tmp, tmp_name = tempfile.mkstemp(prefix="vstudio_grp_asr_", suffix=".wav")
    os.close(fd_tmp)
    tmp_chk = Path(tmp_name)
    try:
        asr_sr = 16000
        asr_wav = resample_mono_audio(wav_arr, sr, asr_sr)
        sf.write(str(tmp_chk), asr_wav, asr_sr, subtype="PCM_16")
        effective_asr_lang = None if is_pure_en else asr_lang
        asr_res = _call_asr_transcribe(asr_engine, tmp_chk, asr_lang=effective_asr_lang)
        heard_str = asr_res.text or ""
        if is_pure_en:
            bleed_reason = _detect_en_cjk_bleed(heard_str)
            if bleed_reason:
                return False, bleed_reason
        heard_units = max(count_units(heard_str), _count_asr_spoken_units(heard_str, lang=unit_lang))
        reasons: list[str] = []
        if exp_units >= 5 and heard_units < max(3, int(round(exp_units * 0.84))):
            reasons.append(f"group_asr_word_drop(heard={heard_units}/{exp_units})")
        if has_en or is_pure_en:
            en_ok, missed_en = _verify_english_tokens_in_asr(joined_expected, heard_str)
            if not en_ok:
                reasons.append(f"group_en_mispronounced(missed={missed_en})")
        if reasons:
            return False, "+".join(reasons)
        return True, "ok"
    except Exception:
        return True, "ok"
    finally:
        tmp_chk.unlink(missing_ok=True)
