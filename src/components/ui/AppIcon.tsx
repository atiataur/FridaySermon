import React from 'react';

export const APP_ICON_NAMES = [
  'play',
  'pause',
  'spinner',
  'volume',
  'volume-muted',
  'download',
  'popout',
  'external-link',
  'video',
  'sun',
  'moon',
  'check',
  'close',
  'restart',
  'headphones',
  'book',
  'star',
  'star-filled',
  'arch',
  'users',
  'clock',
  'search',
  'share',
  'calendar',
  'user',
  'plus',
  'edit',
  'trash',
  'upload',
  'quiz',
  'info',
] as const;

export type AppIconName = (typeof APP_ICON_NAMES)[number];

export interface AppIconProps {
  name: AppIconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
  title?: string;
  style?: React.CSSProperties;
}

function renderGlyph(name: AppIconName): React.ReactElement {
  switch (name) {
    case 'play':
      return <polygon points="7,4 20,12 7,20" fill="currentColor" stroke="none" />;
    case 'pause':
      return (
        <>
          <rect x="6" y="4" width="4.5" height="16" rx="1.2" fill="currentColor" stroke="none" />
          <rect x="13.5" y="4" width="4.5" height="16" rx="1.2" fill="currentColor" stroke="none" />
        </>
      );
    case 'spinner':
      return <path d="M12 3a9 9 0 1 0 9 9" />;
    case 'volume':
      return (
        <>
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M18.8 5.5a9.5 9.5 0 0 1 0 13" />
        </>
      );
    case 'volume-muted':
      return (
        <>
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
          <line x1="22" y1="9" x2="16" y2="15" />
          <line x1="16" y1="9" x2="22" y2="15" />
        </>
      );
    case 'download':
      return (
        <>
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="7 10 12 15 17 10" />
          <line x1="12" y1="15" x2="12" y2="3" />
        </>
      );
    case 'popout':
      return (
        <>
          <rect x="2" y="4" width="20" height="16" rx="2.2" />
          <rect x="11.5" y="10.5" width="7.5" height="6.5" rx="1.2" fill="currentColor" stroke="none" />
        </>
      );
    case 'external-link':
      return (
        <>
          <path d="M15 3h6v6" />
          <path d="M10 14 21 3" />
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
        </>
      );
    case 'video':
      return (
        <>
          <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
          <polygon points="10 9.2 15.5 12 10 14.8 10 9.2" />
        </>
      );
    case 'sun':
      return (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
        </>
      );
    case 'moon':
      return <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />;
    case 'check':
      return <polyline points="20 6 9 17 4 12" />;
    case 'close':
      return (
        <>
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </>
      );
    case 'restart':
      return (
        <>
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
          <polyline points="3 3 3 8 8 8" />
        </>
      );
    case 'headphones':
      return (
        <>
          <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
          <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3v5Z" />
          <path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3v5Z" />
        </>
      );
    case 'book':
      return (
        <>
          <path d="M2.5 6.5c2.8-1.5 6.3-1.2 9.5 1.1 3.2-2.3 6.7-2.6 9.5-1.1v10.6c-3-1.4-6.4-1.1-9.5 1-3.1-2.1-6.5-2.4-9.5-1V6.5Z" />
          <path d="M12 7.6v10.5" />
          <path d="M5.5 9.6c1.5-.3 2.9-.1 4.1.5" />
          <path d="M5.5 12.7c1.5-.3 2.9-.1 4.1.5" />
          <path d="M18.5 9.6c1.5-.3 2.9-.1 4.1.5" />
          <path d="M18.5 12.7c1.5-.3 2.9-.1 4.1.5" />
          <path d="M8.5 21l3.5-2.3L15.5 21" />
        </>
      );
    case 'star':
      return (
        <>
          <rect x="5.5" y="5.5" width="13" height="13" rx="0.8" />
          <rect x="5.5" y="5.5" width="13" height="13" rx="0.8" transform="rotate(45 12 12)" />
          <circle cx="12" cy="12" r="2.2" />
        </>
      );
    case 'star-filled':
      return (
        <path
          d="M12 3l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.2-4.1 5.8-.8L12 3Z"
          fill="currentColor"
          stroke="none"
        />
      );
    case 'arch':
      return (
        <>
          <path d="M12 2.4v2.1" />
          <path d="M10.9 3.4a1.3 1.3 0 1 0 2.2 0" />
          <path d="M5 20.5v-8.2C5 8.6 8.2 6.2 12 4.5c3.8 1.7 7 4.1 7 7.8v8.2" />
          <path d="M8.8 20.5v-5.6c0-2 1.4-3.3 3.2-4.2 1.8.9 3.2 2.2 3.2 4.2v5.6" />
          <path d="M3 20.5h18" />
        </>
      );
    case 'users':
      return (
        <>
          <circle cx="9" cy="8" r="3" />
          <circle cx="16.5" cy="9.5" r="2.5" />
          <path d="M3.5 19a5.5 5.5 0 0 1 11 0M14 19a4.2 4.2 0 0 1 6.5-3.4" />
        </>
      );
    case 'clock':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <polyline points="12 7 12 12 15.5 14" />
        </>
      );
    case 'search':
      return (
        <>
          <circle cx="11" cy="11" r="7" />
          <line x1="20" y1="20" x2="16.2" y2="16.2" />
        </>
      );
    case 'share':
      return (
        <>
          <circle cx="18" cy="5" r="2.8" />
          <circle cx="6" cy="12" r="2.8" />
          <circle cx="18" cy="19" r="2.8" />
          <line x1="8.4" y1="10.7" x2="15.6" y2="6.3" />
          <line x1="8.4" y1="13.3" x2="15.6" y2="17.7" />
        </>
      );
    case 'calendar':
      return (
        <>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <line x1="16" y1="3" x2="16" y2="7" />
          <line x1="8" y1="3" x2="8" y2="7" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </>
      );
    case 'user':
      return (
        <>
          <circle cx="12" cy="8.5" r="4" />
          <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
        </>
      );
    case 'plus':
      return (
        <>
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </>
      );
    case 'edit':
      return (
        <>
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
        </>
      );
    case 'trash':
      return (
        <>
          <polyline points="3 6 5 6 21 6" />
          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
          <path d="M10 11v6M14 11v6" />
          <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
        </>
      );
    case 'upload':
      return (
        <>
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="17 8 12 3 7 8" />
          <line x1="12" y1="3" x2="12" y2="15" />
        </>
      );
    case 'quiz':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M9.4 9.5a2.6 2.6 0 0 1 5.1.8c0 1.7-2.5 2.1-2.5 3.7" />
          <circle cx="12" cy="17.2" r="0.6" fill="currentColor" stroke="none" />
        </>
      );
    case 'info':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <line x1="12" y1="11" x2="12" y2="16.5" />
          <circle cx="12" cy="7.8" r="0.7" fill="currentColor" stroke="none" />
        </>
      );
  }
}

export function AppIcon({
  name,
  size = 18,
  strokeWidth = 2,
  className = '',
  title,
  style,
}: AppIconProps): React.ReactElement {
  const isSolid = name === 'play' || name === 'pause' || name === 'star-filled';
  const classes = className ? `ui-icon ${className}` : 'ui-icon';

  return (
    <svg
      className={classes}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={isSolid ? 'currentColor' : 'none'}
      stroke={isSolid ? 'none' : 'currentColor'}
      strokeWidth={isSolid ? undefined : strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : 'true'}
      role={title ? 'img' : undefined}
      style={style}
    >
      {title && <title>{title}</title>}
      {renderGlyph(name)}
    </svg>
  );
}

export default AppIcon;
