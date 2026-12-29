import React from 'react';

export interface MtaBrandMarkProps {
  onClick?: () => void;
}

export function MtaBrandMark({ onClick }: MtaBrandMarkProps): React.ReactElement {
  const inner = (
    <>
      <span className="fs-brand-emblem" aria-hidden="true">
        <svg viewBox="0 0 44 44" width="38" height="38" fill="none">
          <circle cx="22" cy="22" r="20.5" fill="var(--bg-banner-fallback)" stroke="var(--accent-gold)" strokeWidth="1.6" />
          <circle cx="22" cy="22" r="16.5" stroke="var(--accent-gold)" strokeOpacity="0.32" strokeWidth="0.9" />
          <path
            d="M13 31.5V20C13 14.3 17.3 10.6 22 8.7C26.7 10.6 31 14.3 31 20V31.5"
            stroke="var(--accent-gold)"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M17.5 31.5V23.2C17.5 19.7 19.6 17.5 22 16.2C24.4 17.5 26.5 19.7 26.5 23.2V31.5"
            fill="var(--accent-sage)"
            fillOpacity="0.28"
            stroke="var(--accent-gold)"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
          <line x1="10.5" y1="31.5" x2="33.5" y2="31.5" stroke="var(--accent-gold)" strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="22" cy="23.5" r="1.6" fill="var(--accent-gold)" />
        </svg>
      </span>
      <span className="fs-brand-copy">
        <span className="fs-brand-title-row">
          <span className="fs-brand-title">Friday Sermon</span>
          <span className="fs-brand-source-pill">
            <span className="fs-pill-text">MTA · Al Islam</span>
          </span>
        </span>
        <span className="fs-brand-urdu" lang="ur" dir="rtl">خطبہ جمعہ</span>
      </span>
    </>
  );

  if (onClick) {
    return (
      <button type="button" className="fs-brand" onClick={onClick} aria-label="Friday Sermon home — jump to latest">
        {inner}
      </button>
    );
  }
  return <div className="fs-brand">{inner}</div>;
}

export default MtaBrandMark;
