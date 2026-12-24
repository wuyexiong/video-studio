import React from 'react';

interface IconProps {
  size?: number;
  className?: string;
}

const BaseIcon: React.FC<IconProps & { children: React.ReactNode }> = ({ size = 13, className, children }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    style={{ flexShrink: 0, display: 'inline-block', verticalAlign: 'middle' }}
    aria-hidden="true"
  >
    {children}
  </svg>
);

export const IconBrandMark: React.FC<IconProps> = ({ size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    style={{ flexShrink: 0, display: 'inline-block' }}
    aria-hidden="true"
  >
    <rect x="2" y="2.5" width="2.6" height="11" rx="1" fill="currentColor" />
    <polygon points="7,3 14.5,8 7,13" fill="currentColor" />
  </svg>
);

export const IconArrowLeft: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M10 3.5L5.5 8L10 12.5" />
  </BaseIcon>
);

export const IconFolder: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M2 4.5C2 3.7 2.7 3 3.5 3H6.2L7.5 4.5H12.5C13.3 4.5 14 5.2 14 6V11.5C14 12.3 13.3 13 12.5 13H3.5C2.7 13 2 12.3 2 11.5V4.5Z" />
  </BaseIcon>
);

export const IconPlay: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <polygon points="4.5,3 13,8 4.5,13" fill="currentColor" stroke="none" />
  </BaseIcon>
);

export const IconPause: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="4" y="3" width="2.5" height="10" rx="0.6" fill="currentColor" stroke="none" />
    <rect x="9.5" y="3" width="2.5" height="10" rx="0.6" fill="currentColor" stroke="none" />
  </BaseIcon>
);

export const IconSkipBack: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M3.5 3.5V12.5" />
    <polygon points="12.5,3.5 6,8 12.5,12.5" />
  </BaseIcon>
);

export const IconSkipForward: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M12.5 3.5V12.5" />
    <polygon points="3.5,3.5 10,8 3.5,12.5" />
  </BaseIcon>
);

export const IconDiff: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M9 2L4 9H8.5L7 14L12 7H7.5L9 2Z" />
  </BaseIcon>
);

export const IconGrid: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" />
    <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" />
    <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" />
    <rect x="9" y="9" width="4.5" height="4.5" rx="1" />
  </BaseIcon>
);

export const IconFilm: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="2" y="3" width="12" height="10" rx="1.5" />
    <path d="M5 3V13M11 3V13M2 6.5H5M11 6.5H14M2 9.5H5M11 9.5H14" />
  </BaseIcon>
);

export const IconSliders: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M2.5 4.5H13.5M2.5 8H13.5M2.5 11.5H13.5" />
    <circle cx="5.5" cy="4.5" r="1.3" fill="currentColor" />
    <circle cx="10.5" cy="8" r="1.3" fill="currentColor" />
    <circle cx="6.5" cy="11.5" r="1.3" fill="currentColor" />
  </BaseIcon>
);

export const IconActivity: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M2 8.5H4.5L6.5 3.5L9.5 12.5L11.5 8.5H14" />
  </BaseIcon>
);

export const IconDownload: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M8 2.5V10M8 10L5 7M8 10L11 7M3 13H13" />
  </BaseIcon>
);

export const IconRepeat: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M11.5 2.5L13.5 4.5L11.5 6.5" />
    <path d="M3 7.5V6C3 5.2 3.7 4.5 4.5 4.5H13.5" />
    <path d="M4.5 13.5L2.5 11.5L4.5 9.5" />
    <path d="M13 8.5V10C13 10.8 12.3 11.5 11.5 11.5H2.5" />
  </BaseIcon>
);

export const IconCheck: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M3 8.2L6.4 11.6L13 4.5" />
  </BaseIcon>
);

export const IconCopy: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="5.5" y="5.5" width="8" height="8" rx="1.4" />
    <path d="M3.5 10.5H3C2.4 10.5 2 10.1 2 9.5V3C2 2.4 2.4 2 3 2H9.5C10.1 2 10.5 2.4 10.5 3V3.5" />
  </BaseIcon>
);

export const IconPlus: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M8 3.2V12.8M3.2 8H12.8" />
  </BaseIcon>
);

export const IconSave: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M3 3C3 2.4 3.4 2 4 2H10.8L13.5 4.7V12.5C13.5 13.1 13.1 13.5 12.5 13.5H4C3.4 13.5 3 13.1 3 12.5V3Z" />
    <path d="M5.5 2V5.5H10V2" />
    <rect x="5.5" y="8.5" width="5" height="5" />
  </BaseIcon>
);

export const IconTerminal: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="2" y="2.5" width="12" height="11" rx="1.6" />
    <path d="M4.8 6.2L7 8.2L4.8 10.2M8.5 10.2H11.2" />
  </BaseIcon>
);

export const IconRefresh: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M13 8A5 5 0 1 1 11.4 4.3" />
    <path d="M12.5 2.5V5.2H9.8" />
  </BaseIcon>
);

export const IconStop: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="4" y="4" width="8" height="8" rx="1.2" fill="currentColor" stroke="none" />
  </BaseIcon>
);

export const IconX: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M4 4L12 12M12 4L4 12" />
  </BaseIcon>
);

export const IconUndo: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M5.5 4L2.5 7L5.5 10" />
    <path d="M3 7H9.5C11.5 7 13 8.5 13 10.5C13 12 11.8 13 10.2 13H8" />
  </BaseIcon>
);

export const IconRedo: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M10.5 4L13.5 7L10.5 10" />
    <path d="M13 7H6.5C4.5 7 3 8.5 3 10.5C3 12 4.2 13 5.8 13H8" />
  </BaseIcon>
);

export const IconMic: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="5.8" y="2" width="4.4" height="7" rx="2.2" />
    <path d="M3.8 7.5C3.8 9.8 5.7 11.5 8 11.5C10.3 11.5 12.2 9.8 12.2 7.5M8 11.5V14M5.8 14H10.2" />
  </BaseIcon>
);

export const IconFileText: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M4 2H9.8L12.5 4.7V13C12.5 13.6 12.1 14 11.5 14H4C3.4 14 3 13.6 3 13V3C3 2.4 3.4 2 4 2Z" />
    <path d="M5.5 7.5H10M5.5 10.2H9" />
  </BaseIcon>
);

export const IconTrash: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M3 4.5H13M6 4.5V3H10V4.5M4.5 4.5L5.2 13H10.8L11.5 4.5" />
  </BaseIcon>
);

export const IconEdit: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M11.2 2.6L13.4 4.8L5.6 12.6L2.8 13.2L3.4 10.4L11.2 2.6Z" />
  </BaseIcon>
);

export const IconAlert: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <circle cx="8" cy="8" r="5.8" />
    <path d="M8 5V8.5M8 11H8.01" />
  </BaseIcon>
);

export const IconExternalLink: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M6.5 3.5H3.5C2.9 3.5 2.5 3.9 2.5 4.5V12.5C2.5 13.1 2.9 13.5 3.5 13.5H11.5C12.1 13.5 12.5 13.1 12.5 12.5V9.5" />
    <path d="M9.5 2.5H13.5V6.5" />
    <path d="M7.5 8.5L13.5 2.5" />
  </BaseIcon>
);

export const IconKeyboard: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="2" y="4" width="12" height="8" rx="1.5" />
    <path d="M4.5 6.8H5.5M7.5 6.8H8.5M10.5 6.8H11.5M5.5 9.4H10.5" />
  </BaseIcon>
);

export const IconFilter: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M2.5 3.5H13.5L9.5 8.2V12.5L6.5 11.2V8.2L2.5 3.5Z" />
  </BaseIcon>
);

export const IconVolume: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M2.5 6.5H5L8.5 3.5V12.5L5 9.5H2.5V6.5Z" />
    <path d="M11 5.8C11.9 6.5 12.4 7.2 12.4 8C12.4 8.8 11.9 9.5 11 10.2" />
  </BaseIcon>
);

export const IconVolumeMute: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M2.5 6.5H5L8.5 3.5V12.5L5 9.5H2.5V6.5Z" />
    <path d="M11 6L14 10M14 6L11 10" />
  </BaseIcon>
);

export const IconChevronDown: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M4.5 6.5L8 10L11.5 6.5" />
  </BaseIcon>
);

export const IconTimeline: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="2" y="3" width="5" height="2.4" rx="0.8" />
    <rect x="8.5" y="3" width="5.5" height="2.4" rx="0.8" />
    <rect x="2" y="6.8" width="8.5" height="2.4" rx="0.8" />
    <rect x="12" y="6.8" width="2" height="2.4" rx="0.8" />
    <rect x="2" y="10.6" width="3.5" height="2.4" rx="0.8" />
    <rect x="7" y="10.6" width="7" height="2.4" rx="0.8" />
  </BaseIcon>
);

export const IconCrosshair: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <circle cx="8" cy="8" r="4.5" />
    <path d="M8 2V4.2M8 11.8V14M2 8H4.2M11.8 8H14" />
  </BaseIcon>
);

export const IconCode: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M5.5 4.5L2.5 8L5.5 11.5M10.5 4.5L13.5 8L10.5 11.5M8.8 3.5L7.2 12.5" />
  </BaseIcon>
);

export const IconMaximize: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M2.5 6V3.5C2.5 2.9 2.9 2.5 3.5 2.5H6M10 2.5H12.5C13.1 2.5 13.5 2.9 13.5 3.5V6M13.5 10V12.5C13.5 13.1 13.1 13.5 12.5 13.5H10M6 13.5H3.5C2.9 13.5 2.5 13.1 2.5 12.5V10" />
  </BaseIcon>
);

export const IconChevronRight: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M6.5 4.5L10 8L6.5 11.5" />
  </BaseIcon>
);

export const IconLayers: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <polygon points="8,2.2 14,5.4 8,8.6 2,5.4" />
    <path d="M2 8.4L8 11.6L14 8.4" />
    <path d="M2 11.2L8 14.2L14 11.2" />
  </BaseIcon>
);

export const IconImage: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="2" y="3" width="12" height="10" rx="1.6" />
    <circle cx="5.5" cy="6.2" r="1.1" />
    <path d="M2.5 11.2L6 8L8.8 10.6L10.8 8.8L13.5 11.5" />
  </BaseIcon>
);

export const IconMusic: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M6.5 11.8V4.2L13 3V10.6" />
    <circle cx="4.8" cy="12" r="1.7" />
    <circle cx="11.3" cy="10.8" r="1.7" />
  </BaseIcon>
);

export const IconSparkles: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M8 2.2L9.3 6.2L13.3 7.5L9.3 8.8L8 12.8L6.7 8.8L2.7 7.5L6.7 6.2L8 2.2Z" />
  </BaseIcon>
);

export const IconType: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M3 4V3H13V4M8 3V13M5.8 13H10.2" />
  </BaseIcon>
);

export const IconSidebar: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="2" y="2.5" width="12" height="11" rx="1.6" />
    <path d="M6 2.5V13.5" />
  </BaseIcon>
);

export const IconZoomIn: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <circle cx="7.2" cy="7.2" r="4.5" />
    <path d="M10.6 10.6L13.8 13.8M7.2 5.2V9.2M5.2 7.2H9.2" />
  </BaseIcon>
);

export const IconZoomOut: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <circle cx="7.2" cy="7.2" r="4.5" />
    <path d="M10.6 10.6L13.8 13.8M5.2 7.2H9.2" />
  </BaseIcon>
);

export const IconMagnet: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M4 3V8.2C4 10.4 5.8 12.2 8 12.2C10.2 12.2 12 10.4 12 8.2V3" />
    <path d="M4 5.5H6.5M9.5 5.5H12" />
  </BaseIcon>
);

export const IconSearch: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <circle cx="7.2" cy="7.2" r="4.5" />
    <path d="M10.6 10.6L13.8 13.8" />
  </BaseIcon>
);

export const IconUser: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <circle cx="8" cy="5.5" r="2.5" />
    <path d="M3.2 13.2C3.8 10.8 5.7 9.6 8 9.6C10.3 9.6 12.2 10.8 12.8 13.2" />
  </BaseIcon>
);

export const IconMessageSquare: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M3 3.2H13C13.6 3.2 14 3.6 14 4.2V10.5C14 11.1 13.6 11.5 13 11.5H6.5L3.2 13.8V11.5H3C2.4 11.5 2 11.1 2 10.5V4.2C2 3.6 2.4 3.2 3 3.2Z" />
  </BaseIcon>
);

export const IconSpinner: React.FC<IconProps> = ({ size = 13, className }) => (
  <BaseIcon size={size} className={className ? `vs-spin ${className}` : 'vs-spin'}>
    <circle cx="8" cy="8" r="5.5" strokeOpacity="0.24" />
    <path d="M8 2.5A5.5 5.5 0 0 1 13.5 8" />
  </BaseIcon>
);

export const IconAvatarBear: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M4.6 4.7A1.9 1.9 0 1 1 2.7 7.1" />
    <path d="M11.4 4.7A1.9 1.9 0 1 0 13.3 7.1" />
    <circle cx="8" cy="8.7" r="4.8" />
    <circle cx="6.3" cy="8.1" r="0.65" fill="currentColor" stroke="none" />
    <circle cx="9.7" cy="8.1" r="0.65" fill="currentColor" stroke="none" />
    <path d="M7.1 10.3Q8 11.1 8.9 10.3" />
  </BaseIcon>
);

export const IconWaveform: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M2.5 6.8V9.2M5.25 4.2V11.8M8 2.5V13.5M10.75 4.8V11.2M13.5 6.8V9.2" />
  </BaseIcon>
);
