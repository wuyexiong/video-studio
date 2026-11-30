import React from 'react';
import { TOKENS } from '../theme/tokens';

export const STUDIO_VECTOR_ICON_KEYS: ReadonlySet<string> = new Set([
  'check', 'pass', 'ok',
  'x', 'close', 'fail', 'error',
  'lock',
  'git-branch', 'branch',
  'git-pr', 'pr', 'pull-request',
  'trash', 'garbage', 'delete',
  'alert', 'warning', 'danger',
  'sparkles', 'ai',
  'bot', 'agent', 'robot',
  'eye',
  'stopwatch', 'timer', 'clock',
  'globe', 'web', 'browser',
  'globe-off', 'no-browser',
  'package', 'box', 'bundle',
  'cog', 'gear', 'build',
  'scale', 'judge', 'balance',
  'link', 'connector',
  'zap', 'bolt', 'auto',
  'user', 'person', 'human',
  'shield',
  'bug',
  'cloud',
  'monitor', 'pc', 'desktop',
  'folder',
  'file', 'code', 'file-code',
  'infinity', 'loop',
  'layers',
  'chart', 'bar-chart', 'analytics',
  'key',
  'bell',
  'moon', 'sleep',
]);

export function isStudioVectorIconKey(name?: string): boolean {
  if (!name) return false;
  return STUDIO_VECTOR_ICON_KEYS.has(String(name).trim().toLowerCase());
}

// ============================================================================
// Universal Code-Drawn Geometric Vector Icon Kit (100% Zero Emoji!)
// ============================================================================
export const StudioVectorIcon: React.FC<{
  name?: string;
  color?: string;
  size?: number;
  strokeWidth?: number;
}> = ({ name = 'layers', color = TOKENS.ink, size = 24, strokeWidth = 2.2 }) => {
  const k = String(name || 'layers').trim().toLowerCase();
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    style: { flexShrink: 0, display: 'inline-block', verticalAlign: 'middle' } as React.CSSProperties,
  };

  if (k === 'check' || k === 'pass' || k === 'ok') {
    return (
      <svg {...common}>
        <polyline points="4.5 12.5 9.5 17.5 19.5 6.5" stroke={color} strokeWidth={strokeWidth + 0.4} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (k === 'x' || k === 'close' || k === 'fail' || k === 'error') {
    return (
      <svg {...common}>
        <line x1="6" y1="6" x2="18" y2="18" stroke={color} strokeWidth={strokeWidth + 0.3} strokeLinecap="round" />
        <line x1="18" y1="6" x2="6" y2="18" stroke={color} strokeWidth={strokeWidth + 0.3} strokeLinecap="round" />
      </svg>
    );
  }
  if (k === 'lock') {
    return (
      <svg {...common}>
        <rect x="5" y="11" width="14" height="10" rx="2.5" stroke={color} strokeWidth={strokeWidth} />
        <path d="M8 11V7.5C8 5.29 9.79 3.5 12 3.5C14.21 3.5 16 5.29 16 7.5V11" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      </svg>
    );
  }
  if (k === 'git-branch' || k === 'branch') {
    return (
      <svg {...common}>
        <line x1="6" y1="3" x2="6" y2="15" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
        <circle cx="18" cy="6" r="3" stroke={color} strokeWidth={strokeWidth} />
        <circle cx="6" cy="18" r="3" stroke={color} strokeWidth={strokeWidth} />
        <path d="M18 9C18 13.5 14 15 6 15" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      </svg>
    );
  }
  if (k === 'git-pr' || k === 'pr' || k === 'pull-request') {
    return (
      <svg {...common}>
        <circle cx="6" cy="6" r="2.8" stroke={color} strokeWidth={strokeWidth} />
        <circle cx="6" cy="18" r="2.8" stroke={color} strokeWidth={strokeWidth} />
        <circle cx="18" cy="18" r="2.8" stroke={color} strokeWidth={strokeWidth} />
        <line x1="6" y1="8.8" x2="6" y2="15.2" stroke={color} strokeWidth={strokeWidth} />
        <path d="M13 6H15.5C16.88 6 18 7.12 18 8.5V15.2" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
        <polyline points="15 3.5 12.5 6 15 8.5" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (k === 'trash' || k === 'garbage' || k === 'delete') {
    return (
      <svg {...common}>
        <polyline points="4 7 20 7" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
        <path d="M9 7V4.5C9 3.95 9.45 3.5 10 3.5H14C14.55 3.5 15 3.95 15 4.5V7" stroke={color} strokeWidth={strokeWidth} />
        <path d="M6.5 7L7.5 19.5C7.55 20.3 8.2 21 9 21H15C15.8 21 16.45 20.3 16.5 19.5L17.5 7" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      </svg>
    );
  }
  if (k === 'alert' || k === 'warning' || k === 'danger') {
    return (
      <svg {...common}>
        <path d="M10.3 3.9L2.6 17.2C1.9 18.4 2.8 19.9 4.2 19.9H19.8C21.2 19.9 22.1 18.4 21.4 17.2L13.7 3.9C13 2.7 11 2.7 10.3 3.9Z" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
        <line x1="12" y1="9.5" x2="12" y2="13.8" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
        <circle cx="12" cy="16.8" r="1.1" fill={color} />
      </svg>
    );
  }
  if (k === 'sparkles' || k === 'ai') {
    return (
      <svg {...common}>
        <path d="M12 3L14.1 8.9L20 11L14.1 13.1L12 19L9.9 13.1L4 11L9.9 8.9L12 3Z" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
        <path d="M19 3V6M17.5 4.5H20.5" stroke={color} strokeWidth={strokeWidth - 0.3} strokeLinecap="round" />
      </svg>
    );
  }
  if (k === 'bot' || k === 'agent' || k === 'robot') {
    return (
      <svg {...common}>
        <rect x="4" y="8" width="16" height="12" rx="3.5" stroke={color} strokeWidth={strokeWidth} />
        <line x1="12" y1="4" x2="12" y2="8" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
        <circle cx="12" cy="3.5" r="1.5" fill={color} />
        <circle cx="9" cy="13.5" r="1.4" fill={color} />
        <circle cx="15" cy="13.5" r="1.4" fill={color} />
        <line x1="9.5" y1="17" x2="14.5" y2="17" stroke={color} strokeWidth={strokeWidth - 0.3} strokeLinecap="round" />
      </svg>
    );
  }
  if (k === 'eye') {
    return (
      <svg {...common}>
        <path d="M2.5 12C5 7.2 8.4 5 12 5C15.6 5 19 7.2 21.5 12C19 16.8 15.6 19 12 19C8.4 19 5 16.8 2.5 12Z" stroke={color} strokeWidth={strokeWidth} />
        <circle cx="12" cy="12" r="3.2" stroke={color} strokeWidth={strokeWidth} />
      </svg>
    );
  }
  if (k === 'stopwatch' || k === 'timer' || k === 'clock') {
    return (
      <svg {...common}>
        <circle cx="12" cy="13.5" r="8" stroke={color} strokeWidth={strokeWidth} />
        <line x1="9.5" y1="2.5" x2="14.5" y2="2.5" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
        <line x1="12" y1="2.5" x2="12" y2="5.5" stroke={color} strokeWidth={strokeWidth} />
        <line x1="12" y1="13.5" x2="15.5" y2="10.2" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      </svg>
    );
  }
  if (k === 'globe' || k === 'web' || k === 'browser') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" stroke={color} strokeWidth={strokeWidth} />
        <line x1="3" y1="12" x2="21" y2="12" stroke={color} strokeWidth={strokeWidth - 0.3} />
        <ellipse cx="12" cy="12" rx="4.2" ry="9" stroke={color} strokeWidth={strokeWidth - 0.3} />
      </svg>
    );
  }
  if (k === 'globe-off' || k === 'no-browser') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="8.8" stroke={color} strokeWidth={strokeWidth - 0.2} opacity={0.62} />
        <line x1="3.5" y1="12" x2="20.5" y2="12" stroke={color} strokeWidth={strokeWidth - 0.4} opacity={0.62} />
        <line x1="4" y1="20" x2="20" y2="4" stroke={TOKENS.coral} strokeWidth={strokeWidth + 0.4} strokeLinecap="round" />
      </svg>
    );
  }
  if (k === 'package' || k === 'box' || k === 'bundle') {
    return (
      <svg {...common}>
        <path d="M12 2.8L20 7.3V16.7L12 21.2L4 16.7V7.3L12 2.8Z" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
        <polyline points="4.2 7.5 12 12 19.8 7.5" stroke={color} strokeWidth={strokeWidth - 0.2} />
        <line x1="12" y1="12" x2="12" y2="21" stroke={color} strokeWidth={strokeWidth - 0.2} />
      </svg>
    );
  }
  if (k === 'cog' || k === 'gear' || k === 'build') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="3.4" stroke={color} strokeWidth={strokeWidth} />
        <path d="M12 2.8V5.2M12 18.8V21.2M2.8 12H5.2M18.8 12H21.2M5.5 5.5L7.2 7.2M16.8 16.8L18.5 18.5M18.5 5.5L16.8 7.2M7.2 16.8L5.5 18.5" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      </svg>
    );
  }
  if (k === 'scale' || k === 'judge' || k === 'balance') {
    return (
      <svg {...common}>
        <line x1="12" y1="3.5" x2="12" y2="20.5" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
        <line x1="5" y1="7" x2="19" y2="7" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
        <path d="M5.5 7L3 13.5H8L5.5 7Z" stroke={color} strokeWidth={strokeWidth - 0.3} strokeLinejoin="round" />
        <path d="M18.5 7L16 13.5H21L18.5 7Z" stroke={color} strokeWidth={strokeWidth - 0.3} strokeLinejoin="round" />
        <line x1="8.5" y1="20.5" x2="15.5" y2="20.5" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      </svg>
    );
  }
  if (k === 'link' || k === 'connector') {
    return (
      <svg {...common}>
        <path d="M10 14L14 10" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
        <path d="M7.5 16.5L6 18C4.3 19.7 4.3 22 6 22" stroke="none" />
        <path d="M14.5 6.5L16.5 4.5C18.2 2.8 20.8 2.8 22.2 4.5" stroke="none" />
        <rect x="3.5" y="11.5" width="8.5" height="6" rx="3" transform="rotate(-45 3.5 11.5)" stroke={color} strokeWidth={strokeWidth} />
        <rect x="11.5" y="6.5" width="8.5" height="6" rx="3" transform="rotate(-45 11.5 6.5)" stroke={color} strokeWidth={strokeWidth} />
      </svg>
    );
  }
  if (k === 'zap' || k === 'bolt' || k === 'auto') {
    return (
      <svg {...common}>
        <polygon points="13.5 2.5 5.5 13.5 11.5 13.5 10.5 21.5 18.5 10.5 12.5 10.5 13.5 2.5" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
      </svg>
    );
  }
  if (k === 'user' || k === 'person' || k === 'human') {
    return (
      <svg {...common}>
        <circle cx="12" cy="8" r="3.8" stroke={color} strokeWidth={strokeWidth} />
        <path d="M5 20C5 16.4 8.1 14 12 14C15.9 14 19 16.4 19 20" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      </svg>
    );
  }
  if (k === 'shield') {
    return (
      <svg {...common}>
        <path d="M12 3L20 6.5V12.5C20 17.5 16.6 20.8 12 22.2C7.4 20.8 4 17.5 4 12.5V6.5L12 3Z" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
      </svg>
    );
  }
  if (k === 'bug') {
    return (
      <svg {...common}>
        <rect x="7.5" y="7.5" width="9" height="11.5" rx="4.5" stroke={color} strokeWidth={strokeWidth} />
        <path d="M9.5 7.5V6C9.5 4.6 10.6 3.5 12 3.5C13.4 3.5 14.5 4.6 14.5 6V7.5" stroke={color} strokeWidth={strokeWidth - 0.2} />
        <line x1="3.5" y1="11" x2="7.5" y2="11" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
        <line x1="16.5" y1="11" x2="20.5" y2="11" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
        <line x1="4" y1="16" x2="7.5" y2="15" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
        <line x1="20" y1="16" x2="16.5" y2="15" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      </svg>
    );
  }
  if (k === 'cloud') {
    return (
      <svg {...common}>
        <path d="M6.5 18.5H17.5C20 18.5 21.8 16.7 21.8 14.3C21.8 12.1 20.2 10.3 18 10.1C17.2 6.8 14.3 4.5 10.8 4.5C6.8 4.5 3.6 7.7 3.6 11.7C3.6 12 3.6 12.3 3.7 12.6C2.4 13.3 1.8 14.6 1.8 16C1.8 17.5 3.1 18.5 4.8 18.5H6.5Z" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
      </svg>
    );
  }
  if (k === 'monitor' || k === 'pc' || k === 'desktop') {
    return (
      <svg {...common}>
        <rect x="2.5" y="4" width="19" height="13" rx="2.2" stroke={color} strokeWidth={strokeWidth} />
        <line x1="8.5" y1="20.5" x2="15.5" y2="20.5" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
        <line x1="12" y1="17" x2="12" y2="20.5" stroke={color} strokeWidth={strokeWidth} />
      </svg>
    );
  }
  if (k === 'folder') {
    return (
      <svg {...common}>
        <path d="M3 6.5C3 5.4 3.9 4.5 5 4.5H9.2L11.4 7H19C20.1 7 21 7.9 21 9V18C21 19.1 20.1 20 19 20H5C3.9 20 3 19.1 3 18V6.5Z" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
      </svg>
    );
  }
  if (k === 'file' || k === 'code' || k === 'file-code') {
    return (
      <svg {...common}>
        <path d="M6 3.5H14L19 8.5V19.5C19 20.3 18.3 21 17.5 21H6C5.2 21 4.5 20.3 4.5 19.5V5C4.5 4.2 5.2 3.5 6 3.5Z" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
        <polyline points="13.8 3.5 13.8 8.8 19 8.8" stroke={color} strokeWidth={strokeWidth - 0.2} />
      </svg>
    );
  }
  if (k === 'infinity' || k === 'loop') {
    return (
      <svg {...common}>
        <path d="M18.2 8.8C16.5 8.8 15.1 10 12 13.2C8.9 16.4 7.5 17.6 5.8 17.6C3.7 17.6 2.2 15.9 2.2 13.2C2.2 10.5 3.7 8.8 5.8 8.8C7.5 8.8 8.9 10 12 13.2C15.1 16.4 16.5 17.6 18.2 17.6C20.3 17.6 21.8 15.9 21.8 13.2C21.8 10.5 20.3 8.8 18.2 8.8Z" stroke={color} strokeWidth={strokeWidth + 0.3} strokeLinecap="round" />
      </svg>
    );
  }
  if (k === 'key') {
    return (
      <svg {...common}>
        <circle cx="8" cy="14" r="4" stroke={color} strokeWidth={strokeWidth} />
        <path d="M11 11L19.5 4.5M16.5 7L19 9.5M14 9L16 11" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (k === 'bell') {
    return (
      <svg {...common}>
        <path d="M6.5 10C6.5 6.96 8.96 4.5 12 4.5C15.04 4.5 17.5 6.96 17.5 10C17.5 14 19.5 16 19.5 16H4.5C4.5 16 6.5 14 6.5 10Z" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
        <path d="M10 19C10.4 19.9 11.1 20.5 12 20.5C12.9 20.5 13.6 19.9 14 19" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      </svg>
    );
  }
  if (k === 'moon' || k === 'sleep') {
    return (
      <svg {...common}>
        <path d="M19.5 14.2A7.5 7.5 0 0 1 9.8 4.5A7.5 7.5 0 1 0 19.5 14.2Z" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
      </svg>
    );
  }
  if (k === 'chart' || k === 'bar-chart' || k === 'analytics') {
    return (
      <svg {...common}>
        <line x1="3.5" y1="20" x2="20.5" y2="20" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
        <rect x="5.5" y="12.5" width="3.2" height="7.5" rx="1" stroke={color} strokeWidth={strokeWidth - 0.3} fill={color} fillOpacity={0.22} />
        <rect x="10.4" y="8.5" width="3.2" height="11.5" rx="1" stroke={color} strokeWidth={strokeWidth - 0.3} fill={color} fillOpacity={0.45} />
        <rect x="15.3" y="4.5" width="3.2" height="15.5" rx="1" stroke={color} strokeWidth={strokeWidth - 0.3} fill={color} fillOpacity={0.8} />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <polygon points="12 3 21 8 12 13 3 8 12 3" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
      <polyline points="3 13 12 18 21 13" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      <polyline points="3 17.5 12 22.5 21 17.5" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

// Code-drawn vector icon helper for gauges & stages (zero emoji dependency)
export const GaugeVectorIcon: React.FC<{ kind?: string; color: string; size?: number }> = ({ kind = 'eye', color, size = 38 }) => {
  const norm = (() => {
    const k = String(kind || '').trim().toLowerCase();
    if (k.includes('eye') || k.includes('read') || k.includes('open')) return 'eye';
    if (k.includes('lock') || k.includes('write') || k.includes('strict')) return 'lock';
    if (k.includes('shield') || k.includes('guard')) return 'shield';
    if (k.includes('bolt') || k.includes('speed') || k.includes('fast') || k.includes('zap')) return 'bolt';
    if (k.includes('chart') || k.includes('bar')) return 'chart';
    return 'eye';
  })();

  if (norm === 'lock') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <rect x="7" y="16" width="22" height="16" rx="4" stroke={color} strokeWidth="2.8" fill="rgba(224,85,73,0.12)" />
        <path d="M12 16V11.5C12 8.186 14.686 5.5 18 5.5C21.314 5.5 24 8.186 24 11.5V16" stroke={color} strokeWidth="2.8" strokeLinecap="round" />
        <circle cx="18" cy="24" r="2.5" fill={color} />
      </svg>
    );
  }
  if (norm === 'shield') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <path d="M18 4.5L29 9V17.5C29 24.8 24.2 30.2 18 32.5C11.8 30.2 7 24.8 7 17.5V9L18 4.5Z" stroke={color} strokeWidth="2.6" fill="rgba(23,183,166,0.12)" />
        <polyline points="13.2 18.2 16.6 21.6 23.2 14.8" stroke={color} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (norm === 'bolt') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <polygon points="20.5 4 9.5 20 17.5 20 15.5 32 26.5 16 18.5 16 20.5 4" stroke={color} strokeWidth="2.5" strokeLinejoin="round" fill="rgba(254,138,0,0.16)" />
      </svg>
    );
  }
  if (norm === 'chart') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <rect x="6" y="20" width="5.5" height="10" rx="2" fill={color} opacity="0.55" />
        <rect x="15.2" y="13" width="5.5" height="17" rx="2" fill={color} opacity="0.8" />
        <rect x="24.5" y="7" width="5.5" height="23" rx="2" fill={color} />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
      <path d="M3.5 18C6.8 11.2 12 7.8 18 7.8C24 7.8 29.2 11.2 32.5 18C29.2 24.8 24 28.2 18 28.2C12 28.2 6.8 24.8 3.5 18Z" stroke={color} strokeWidth="2.6" fill="rgba(23,183,166,0.10)" />
      <circle cx="18" cy="18" r="5" stroke={color} strokeWidth="2.6" fill={color} fillOpacity="0.28" />
      <circle cx="18" cy="18" r="2.2" fill={color} />
    </svg>
  );
};
