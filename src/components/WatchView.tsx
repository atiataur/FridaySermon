import { useMemo, useState } from 'react';
import type { KidsSermonEpisode, LiveFridaySermonData } from '../services/fridaySermonService';
import { AppIcon, ChevronIcon, HonorificText } from './ui';

export interface WatchViewProps {
  activeSermon: LiveFridaySermonData | null;
  latestSermon: LiveFridaySermonData | null;
  kidsEpisodes: readonly KidsSermonEpisode[];
  kidsBrandUrl: string;
  kidsLoading: boolean;
  mtaLiveUrl: string;
}

const MTA_ALL_SERMONS_URL = 'https://www.mta.tv/brand/2/friday-sermon';

export function WatchView({
  activeSermon,
  latestSermon,
  kidsEpisodes,
  kidsBrandUrl,
  kidsLoading,
  mtaLiveUrl,
}: WatchViewProps) {
  const [fs4kidsOpen, setFs4kidsOpen] = useState<boolean>(false);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});

  const displaySermon = activeSermon ?? latestSermon;
  const watchUrl = displaySermon?.mtaUrl || displaySermon?.youtubeUrl || MTA_ALL_SERMONS_URL;
  const targetDate = displaySermon?.sermonDate ?? null;

  const orderedEpisodes = useMemo(() => {
    if (!targetDate) return kidsEpisodes.slice(0, 6);
    const matched = kidsEpisodes.filter((ep) => ep.sermonDate === targetDate);
    const rest = kidsEpisodes.filter((ep) => ep.sermonDate !== targetDate);
    return [...matched, ...rest].slice(0, 6);
  }, [kidsEpisodes, targetDate]);

  const hasMatchedWeekEpisode = Boolean(
    targetDate && orderedEpisodes.some((ep) => ep.sermonDate === targetDate)
  );

  return (
    <div className="fs-stage">
      <article className="fs-watch-card" aria-label="Watch Friday Sermon on MTA International">
        <div className="fs-hero-banner fs-watch-banner" aria-hidden="true">
          <img
            className="fs-hero-banner-img"
            src="/art/friday-sermon-mubarak.webp"
            alt=""
            loading="eager"
          />
          <div className="fs-hero-banner-scrim" />
          <div className="fs-hero-banner-overlay">
            <div className="fs-hero-banner-top">
              <span className="fs-banner-chip">
                <span className="fs-live-dot" aria-hidden="true" />
                <span className="fs-pill-text">MTA International Broadcast</span>
              </span>
            </div>
            <div className="fs-hero-banner-bottom">
              <span className="fs-hero-location">
                <AppIcon name="video" size={15} />
                <span>Full HD Broadcast &amp; Live Stream</span>
              </span>
              <span className="fs-hero-arabic-tag" lang="ur" dir="rtl">خطبہ جمعہ</span>
            </div>
          </div>
        </div>

        <div className="fs-hero-body">
          <div className="fs-hero-title-group">
            <span className="fs-kicker">
              <AppIcon name="calendar" size={13} />
              <span>{displaySermon?.displayDate ?? 'Weekly Friday Sermon'}</span>
            </span>
            <h1 className="fs-hero-title fs-watch-title">
              <HonorificText text={displaySermon?.title ?? 'Watch the Friday Sermon'} />
            </h1>
            <p className="fs-hero-subtitle">
              Watch the full weekly broadcast or tune in live on MTA International.
            </p>
          </div>

          <div className="fs-hero-actions">
            <a
              href={watchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary"
            >
              <AppIcon name="video" size={16} />
              <span>Watch on MTA ↗</span>
            </a>
            <a
              href={mtaLiveUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary"
            >
              <span className="fs-live-dot" aria-hidden="true" />
              <span>MTA Live Stream ↗</span>
            </a>
            <a
              href={MTA_ALL_SERMONS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary"
            >
              <span>All Sermons on MTA ↗</span>
            </a>
          </div>
        </div>
      </article>

      {/* Collapsible MTA Friday Sermon 4 Kids (collapsed by default) */}
      <div className="fs-fs4kids-wrap">
        <button
          type="button"
          className={`fs-fs4kids-toggle${fs4kidsOpen ? ' fs-fs4kids-toggle--open' : ''}`}
          aria-expanded={fs4kidsOpen}
          aria-controls="fs-fs4kids-panel"
          onClick={() => setFs4kidsOpen((prev) => !prev)}
        >
          <span className="fs-fs4kids-toggle-left">
            <span className="fs-fs4kids-toggle-icon" aria-hidden="true">
              <AppIcon name="video" size={18} />
            </span>
            <span className="fs-fs4kids-toggle-copy">
              <span className="fs-fs4kids-toggle-title">MTA Friday Sermon 4 Kids</span>
              <span className="fs-fs4kids-toggle-sub">
                {hasMatchedWeekEpisode
                  ? 'This week’s episode ready to watch'
                  : 'Weekly video episodes for younger listeners'}
              </span>
            </span>
          </span>
          <span className="fs-fs4kids-toggle-right">
            <span className={`fs-mini-badge${hasMatchedWeekEpisode ? ' fs-mini-badge--sage' : ''}`}>
              <span className="fs-pill-text">
                {kidsLoading
                  ? 'Loading…'
                  : orderedEpisodes.length > 0
                    ? `${orderedEpisodes.length} episode${orderedEpisodes.length === 1 ? '' : 's'}`
                    : 'Watch on MTA'}
              </span>
            </span>
            <ChevronIcon direction={fs4kidsOpen ? 'up' : 'down'} size={16} />
          </span>
        </button>

        {fs4kidsOpen && (
          <div id="fs-fs4kids-panel" className="fs-fs4kids-panel">
            {kidsLoading ? (
              <div className="fs-archive-status" role="status">
                <AppIcon name="spinner" size={16} className="sap-spin" />
                <span>Loading latest episodes from MTA…</span>
              </div>
            ) : orderedEpisodes.length === 0 ? (
              <div className="fs-kids-fallback">
                <p>Watch kid-friendly weekly Friday Sermon summaries directly on MTA International.</p>
                <a
                  href={kidsBrandUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary"
                >
                  <span>Open Friday Sermon 4 Kids</span>
                  <AppIcon name="external-link" size={14} />
                </a>
              </div>
            ) : (
              <div className="fs-kids-grid">
                {orderedEpisodes.map((ep) => {
                  const isMatchedWeek = Boolean(targetDate && ep.sermonDate === targetDate);
                  const thumbFailed = Boolean(brokenThumbs[ep.pid]);
                  return (
                    <a
                      key={ep.pid}
                      href={ep.watchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`fs-kids-card${isMatchedWeek ? ' fs-kids-card--matched' : ''}`}
                    >
                      <div className="fs-kids-thumb-wrap">
                        {ep.thumbnailUrl && !thumbFailed ? (
                          <img
                            src={ep.thumbnailUrl}
                            alt=""
                            className="fs-kids-thumb"
                            loading="lazy"
                            decoding="async"
                            onError={() =>
                              setBrokenThumbs((prev) => ({ ...prev, [ep.pid]: true }))
                            }
                          />
                        ) : (
                          <div className="fs-kids-thumb-fallback" aria-hidden="true">
                            <AppIcon name="video" size={26} />
                          </div>
                        )}
                        <span className={`fs-kids-badge${isMatchedWeek ? ' fs-kids-badge--matched' : ''}`}>
                          <span className="fs-pill-text">
                            {isMatchedWeek ? 'This Week’s Episode' : 'FS4KIDS'}
                          </span>
                        </span>
                      </div>
                      <div className="fs-kids-card-body">
                        <h4 className="fs-kids-title">
                          <HonorificText text={ep.title} />
                        </h4>
                        <p className="fs-kids-desc">
                          <HonorificText text={ep.description} />
                        </p>
                        <span className="fs-kids-cta">
                          <span>Watch on MTA</span>
                          <AppIcon name="external-link" size={13} />
                        </span>
                      </div>
                    </a>
                  );
                })}
              </div>
            )}

            <div className="fs-fs4kids-footer">
              <a
                href={kidsBrandUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="fs-text-link"
              >
                <span>Browse all FS4KIDS on MTA</span>
                <AppIcon name="external-link" size={14} />
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default WatchView;
