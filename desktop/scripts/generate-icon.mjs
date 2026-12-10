#!/usr/bin/env node
/**
 * Generate a crisp, anti-aliased Warm Matte Editorial macOS app icon (`assets/icon.png` + `assets/icon.icns`)
 * in pure Node.js (zero external deps, zero `sips`/`iconutil` subprocesses — works cleanly offline & in CI).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, '../assets');
const OUT_PNG = path.join(ASSETS_DIR, 'icon.png');
const OUT_ICNS = path.join(ASSETS_DIR, 'icon.icns');

fs.mkdirSync(ASSETS_DIR, { recursive: true });

// Minimal PNG encoder (RGBA 8-bit)
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crcBuf]);
}
function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function pointInTri(px, py, ax, ay, bx, by, cx, cy) {
  const v0x = cx - ax, v0y = cy - ay;
  const v1x = bx - ax, v1y = by - ay;
  const v2x = px - ax, v2y = py - ay;
  const d00 = v0x * v0x + v0y * v0y;
  const d01 = v0x * v1x + v0y * v1y;
  const d02 = v0x * v2x + v0y * v2y;
  const d11 = v1x * v1x + v1y * v1y;
  const d12 = v1x * v2x + v1y * v2y;
  const inv = 1 / (d00 * d11 - d01 * d01);
  const u = (d11 * d02 - d01 * d12) * inv;
  const v = (d00 * d12 - d01 * d02) * inv;
  return u >= 0 && v >= 0 && u + v <= 1;
}

function renderIconPng(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = [
    [-0.25, -0.25],
    [0.25, -0.25],
    [-0.25, 0.25],
    [0.25, 0.25],
  ];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rAcc = 0, gAcc = 0, bAcc = 0, aAcc = 0;
      for (const [ox, oy] of samples) {
        const nx = ((x + 0.5 + ox) / size) * 2 - 1;
        const ny = ((y + 0.5 + oy) / size) * 2 - 1;

        const dOuter = sdRoundedBox(nx, ny, 0.82, 0.82, 0.36);
        if (dOuter > 0) continue;

        const t = (ny + 0.82) / 1.64;
        let r = 44 - t * 14;
        let g = 44 - t * 14;
        let b = 47 - t * 14;

        if (dOuter > -0.022) {
          r += 24;
          g += 24;
          b += 26;
        }

        const dBar = sdRoundedBox(nx + 0.34, ny, 0.115, 0.42, 0.06);
        if (dBar <= 0) {
          r = 254;
          g = 138 + Math.max(0, -ny) * 18;
          b = 0;
        }

        if (pointInTri(nx, ny, -0.06, -0.37, 0.50, 0.0, -0.06, 0.37)) {
          r = 245;
          g = 245;
          b = 247;
        }

        rAcc += r;
        gAcc += g;
        bAcc += b;
        aAcc += 255;
      }
      const idx = (y * size + x) * 4;
      if (aAcc > 0) {
        rgba[idx] = Math.min(255, Math.round(rAcc / 4));
        rgba[idx + 1] = Math.min(255, Math.round(gAcc / 4));
        rgba[idx + 2] = Math.min(255, Math.round(bAcc / 4));
        rgba[idx + 3] = Math.min(255, Math.round(aAcc / 4));
      }
    }
  }
  return encodePng(size, size, rgba);
}

// Pack Apple ICNS container with modern PNG-encoded icon types
function buildIcns(entries) {
  const chunks = [];
  for (const [osType, pngBuf] of entries) {
    const hdr = Buffer.alloc(8);
    hdr.write(osType, 0, 4, 'ascii');
    hdr.writeUInt32BE(pngBuf.length + 8, 4);
    chunks.push(hdr, pngBuf);
  }
  const body = Buffer.concat(chunks);
  const fileHdr = Buffer.alloc(8);
  fileHdr.write('icns', 0, 4, 'ascii');
  fileHdr.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([fileHdr, body]);
}

const png1024 = renderIconPng(1024);
const png512 = renderIconPng(512);
const png256 = renderIconPng(256);
const png128 = renderIconPng(128);
const png64 = renderIconPng(64);
const png32 = renderIconPng(32);

fs.writeFileSync(OUT_PNG, png1024);
const icnsBuf = buildIcns([
  ['icp5', png32],
  ['icp6', png64],
  ['ic07', png128],
  ['ic08', png256],
  ['ic09', png512],
  ['ic10', png1024],
  ['ic11', png64],
  ['ic12', png128],
  ['ic13', png512],
  ['ic14', png1024],
]);
fs.writeFileSync(OUT_ICNS, icnsBuf);
console.log(`[icon] Generated ${OUT_PNG} and ${OUT_ICNS} (${(icnsBuf.length / 1024).toFixed(1)} KB)`);
