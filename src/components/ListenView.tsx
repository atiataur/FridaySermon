import { useEffect, useMemo, useState, type RefObject } from 'react';
import {
  formatRelativeSyncTime,
  type LiveFridaySermonData,
  type LiveFridaySermonMeta,
  type PendingFridaySermonInfo,
  type RecentFridaySermonItem,
} from '../services/fridaySermonService';
import {
  formatSermonListenLabel,
  formatSermonTime,
  useSermonAudio,
  type SavedSermonProgress,
  type SermonAudioLang,
} from '../context/SermonAudioContext';
import { SermonAudioPlayer } from './SermonAudioPlayer';
import { SermonArchiveSection } from './SermonArchiveSection';
import { AppIcon, ChevronIcon, HonorificText } from './ui';

export interface ListenViewProps {
  stageRef: RefObject<HTMLDivElement>;
  showProfileNudge: boolean;
  onOpenCreateProfile: () => void;
  onDismissProfileNudge: () => void;
  loadingLatest: boolean;
  loadingSelected: boolean;
  selectedError: string | null;
  isPendingSelected: boolean;
  pendingFriday: PendingFridaySermonInfo | null;
  activeSermon: LiveFridaySermonData | null;
  latestSermon: LiveFridaySermonData | null;
  latestMeta: LiveFridaySermonMeta | null;
  recentSermons: readonly RecentFridaySermonItem[];
  selectedDate: string | null;
  isLatestSelected: boolean;
  bookmarks: readonly RecentFridaySermonItem[];
  readingLarge: boolean;
  onSetReadingLarge: (large: boolean) => void;
  onToggleBookmark: (item: RecentFridaySermonItem) => void;
  onSelectSermon: (dateISO: string, scrollToStage?: boolean) => void;
  onSelectPending: () => void;
  onOpenWatchTab: () => void;
  shareCopied: boolean;
  onShare: () => void;
  effectiveAudioLang: SermonAudioLang | null;
  activeAudioUrl: string | null;
  savedActiveProgress: SavedSermonProgress | null;
  activeListenCount: number;
  onToggleAudio: (lang: SermonAudioLang) => void;
  onChangeAudioLang: (lang: SermonAudioLang) => void;
  alIslamUrl: string;
  mtaLiveUrl: string;
}

function estimateReadMinutes(paragraphs: readonly string[]): number {
  const words = paragraphs.reduce((sum, p) => {
    const trimmed = p.trim();
    return sum + (trimmed ? trimmed.split(/\s+/).length : 0);
  }, 0);
  return Math.max(1, Math.round(words / 210));
}

export function ListenView({
  stageRef,
  showProfileNudge,
  onOpenCreateProfile,
  onDismissProfileNudge,
  loadingLatest,
  loadingSelected,
  selectedError,
  isPendingSelected,
  pendingFriday,
  activeSermon,
  latestSermon,
  latestMeta,
  recentSermons,
  selectedDate,
  isLatestSelected,
  bookmarks,
  readingLarge,
  onSetReadingLarge,
  onToggleBookmark,
  onSelectSermon,
  onSelectPending,
  onOpenWatchTab,
  shareCopied,
  onShare,
  effectiveAudioLang,
  activeAudioUrl,
  savedActiveProgress,
  activeListenCount,
  onToggleAudio,
  onChangeAudioLang,
  alIslamUrl,
  mtaLiveUrl,
}: ListenViewProps) {
  const sermonAudio = useSermonAudio();

  // Summaries, synopses, and archive start collapsed by default
  const [showSummary, setShowSummary] = useState<boolean>(false);
  const [showFullSynopsis, setShowFullSynopsis] = useState<boolean>(false);
  const [archiveOpen, setArchiveOpen] = useState<boolean>(false);

  const activeDate = activeSermon?.sermonDate ?? null;
  useEffect(() => {
    setShowSummary(false);
    setShowFullSynopsis(false);
  }, [activeDate]);

  const isActiveSaved = Boolean(
    activeSermon && bookmarks.some((b) => b.sermonDate === activeSermon.sermonDate)
  );

  const synopsisMinutes = useMemo(
    () => (activeSermon ? estimateReadMinutes(activeSermon.paragraphs) : 0),
    [activeSermon]
  );

  const hasDisclosures = Boolean(
    activeSermon && (activeSermon.highlights.length > 0 || activeSermon.paragraphs.length > 0)
  );

  return (
    <div id="listen-read" ref={stageRef} className="fs-stage">
      {showProfileNudge && (
        <div className="fs-profile-nudge" role="status">
          <div className="fs-profile-nudge-copy">
            <AppIcon name="user" size={15} className="fs-profile-nudge-icon" />
            <span>
              Create a profile to keep resume points, saved sermons &amp; quiz scores separate on this device.
            </span>
          </div>
          <div className="fs-profile-nudge-actions">
            <button
              type="button"
              className="btn btn-primary fs-btn-sm"
              onClick={onOpenCreateProfile}
            >
              Create Profile
            </button>
            <button
              type="button"
              className="fs-icon-only-btn"
              aria-label="Dismiss profile reminder"
              onClick={onDismissProfileNudge}
            >
              <AppIcon name="close" size={15} />
            </button>
          </div>
        </div>
      )}

      {/* Primary Broadcast Hero Card */}
      {loadingLatest && !activeSermon && !isPendingSelected ? (
        <div className="fs-state-card" role="status" aria-live="polite">
          <AppIcon name="spinner" size={18} className="sap-spin" />
          <span>Loading the latest Friday Sermon from Al Islam &amp; MTA…</span>
        </div>
      ) : isPendingSelected && pendingFriday ? (
        <article className="fs-hero-card">
          <div className="fs-hero-banner" aria-hidden="true">
            <img
              className="fs-hero-banner-img"
              src="/art/friday-sermon-mubarak.webp"
              alt=""
              loading="eager"
            />
            <div className="fs-hero-banner-scrim" />
            <div className="fs-hero-banner-overlay">
              <div className="fs-hero-banner-top">
                <span className="fs-banner-chip fs-banner-chip--pending">
                  <span className="fs-pending-dot" aria-hidden="true" />
                  <span className="fs-pill-text">Awaiting Upload · {pendingFriday.shortDate}</span>
                </span>
              </div>
              <div className="fs-hero-banner-bottom">
                <span className="fs-hero-location">
                  <AppIcon name="arch" size={15} />
                  <span>Mubarak Mosque · Islamabad, Tilford, UK</span>
                </span>
                <span className="fs-hero-arabic-tag" lang="ur" dir="rtl">خطبہ جمعہ</span>
              </div>
            </div>
          </div>
          <div className="fs-hero-body">
            <span className="fs-kicker">Friday Sermon · {pendingFriday.displayDate}</span>
            <div className="fs-hero-title-group">
              <h1 className="fs-hero-title">Awaiting Official Al Islam Upload</h1>
              <p className="fs-hero-subtitle">
                <HonorificText
                  text={`Huzoor (aba)’s Friday Sermon for ${pendingFriday.displayDate} has concluded. Once Al Islam publishes the official summary and audio, it will appear here automatically.`}
                />
              </p>
            </div>
            <div className="fs-hero-actions">
              <a href={alIslamUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
                Check Al Islam ↗
              </a>
              <a href={mtaLiveUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
                Watch on MTA ↗
              </a>
              {latestSermon && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onSelectSermon(latestSermon.sermonDate)}
                >
                  View Previous ({latestSermon.shortDate})
                </button>
              )}
            </div>
          </div>
        </article>
      ) : loadingSelected ? (
        <div className="fs-state-card" role="status" aria-live="polite">
          <AppIcon name="spinner" size={18} className="sap-spin" />
          <span>Loading Friday Sermon summary &amp; audio links…</span>
        </div>
      ) : selectedError ? (
        <div className="fs-state-card" role="alert">
          <span>{selectedError}</span>
          {latestSermon && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onSelectSermon(latestSermon.sermonDate)}
            >
              Back to Latest
            </button>
          )}
        </div>
      ) : activeSermon ? (
        <article className="fs-hero-card" aria-label={`Friday Sermon for ${activeSermon.displayDate}`}>
          <div className="fs-hero-banner" aria-hidden="true">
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
                  {isLatestSelected && <span className="fs-live-dot" aria-hidden="true" />}
                  <span className="fs-pill-text">
                    {isLatestSelected
                      ? latestMeta?.isNewThisWeek
                        ? 'This Week’s Broadcast'
                        : 'Latest Broadcast'
                      : 'Archive Sermon'}
                  </span>
                </span>
              </div>
              <div className="fs-hero-banner-bottom">
                <span className="fs-hero-location">
                  <AppIcon name="arch" size={15} />
                  <span>Mubarak Mosque · Islamabad, Tilford, UK</span>
                </span>
                <span className="fs-hero-arabic-tag" lang="ur" dir="rtl">خطبہ جمعہ</span>
              </div>
            </div>
          </div>

          <div className="fs-hero-body">
            <div className="fs-hero-meta-row">
              <div className="fs-hero-meta-left">
                <span className="fs-kicker">
                  <AppIcon name="calendar" size={13} />
                  <span>{activeSermon.displayDate}</span>
                </span>
                {activeListenCount > 0 && (
                  <span className="fs-mini-badge fs-mini-badge--sage">
                    <AppIcon name="check" size={11} strokeWidth={2.7} />
                    <span className="fs-pill-text">
                      {formatSermonListenLabel(activeListenCount)}
                    </span>
                  </span>
                )}
              </div>
              <div className="fs-hero-meta-right">
                <button
                  type="button"
                  className={`fs-icon-btn${isActiveSaved ? ' fs-icon-btn--active' : ''}`}
                  aria-pressed={isActiveSaved}
                  onClick={() =>
                    onToggleBookmark({
                      sermonDate: activeSermon.sermonDate,
                      displayDate: activeSermon.displayDate,
                      shortDate: activeSermon.shortDate,
                      title: activeSermon.title,
                      sourceUrl: activeSermon.sourceUrl,
                    })
                  }
                >
                  <AppIcon name={isActiveSaved ? 'star-filled' : 'star'} size={14} />
                  <span>{isActiveSaved ? 'Saved' : 'Save'}</span>
                </button>
                <button
                  type="button"
                  className="fs-icon-btn"
                  onClick={onShare}
                >
                  <AppIcon name={shareCopied ? 'check' : 'share'} size={14} />
                  <span>{shareCopied ? 'Copied' : 'Share'}</span>
                </button>
              </div>
            </div>

            <div className="fs-hero-title-group">
              <h1 className="fs-hero-title">
                <HonorificText text={activeSermon.title} />
              </h1>
              {activeSermon.synopsisHeading &&
                activeSermon.synopsisHeading.toLowerCase() !== activeSermon.title.toLowerCase() && (
                  <p className="fs-hero-subtitle">
                    <HonorificText text={activeSermon.synopsisHeading} />
                  </p>
                )}
              <p className="fs-hero-speaker">
                <HonorificText
                  text={`Delivered by ${activeSermon.deliveredBy} · Official Al Islam & MTA International`}
                />
              </p>
            </div>

            <div className="fs-hero-actions">
              {activeSermon.audioEnUrl && (
                <button
                  type="button"
                  className="btn btn-primary"
                  aria-pressed={effectiveAudioLang === 'en'}
                  onClick={() => onToggleAudio('en')}
                >
                  <AppIcon name="headphones" size={16} />
                  <span>
                    {effectiveAudioLang === 'en'
                      ? 'Stop English'
                      : savedActiveProgress?.lang === 'en'
                        ? `Resume EN · ${formatSermonTime(savedActiveProgress.currentTime)}`
                        : activeListenCount > 0
                          ? 'Listen Again (EN)'
                          : 'Listen (English)'}
                  </span>
                </button>
              )}
              {activeSermon.audioUrUrl && (
                <button
                  type="button"
                  className={effectiveAudioLang === 'ur' ? 'btn btn-primary' : 'btn btn-secondary'}
                  aria-pressed={effectiveAudioLang === 'ur'}
                  onClick={() => onToggleAudio('ur')}
                >
                  <AppIcon name="headphones" size={16} />
                  <span>
                    {effectiveAudioLang === 'ur'
                      ? 'Stop Urdu'
                      : savedActiveProgress?.lang === 'ur'
                        ? `Resume UR · ${formatSermonTime(savedActiveProgress.currentTime)}`
                        : activeListenCount > 0
                          ? 'Listen Again (UR)'
                          : 'Listen (Urdu)'}
                  </span>
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onOpenWatchTab}
              >
                <AppIcon name="video" size={15} />
                <span>Watch</span>
              </button>
              <a
                href={activeSermon.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary"
              >
                <span>Al Islam ↗</span>
              </a>
            </div>

            {effectiveAudioLang && activeAudioUrl && (
              <SermonAudioPlayer
                sermon={activeSermon}
                lang={effectiveAudioLang}
                onChangeLang={onChangeAudioLang}
                onHide={() => {}}
              />
            )}

            {/* Collapsed-by-default Reading Disclosures */}
            {hasDisclosures && (
              <div className="fs-disclosure-stack">
                {activeSermon.highlights.length > 0 && (
                  <div className="fs-disclosure">
                    <button
                      type="button"
                      className={`fs-disclosure-btn${showSummary ? ' fs-disclosure-btn--open' : ''}`}
                      aria-expanded={showSummary}
                      aria-controls="fs-summary-panel"
                      onClick={() => setShowSummary((p) => !p)}
                    >
                      <span className="fs-disclosure-left">
                        <AppIcon name="check" size={15} className="fs-disclosure-icon" />
                        <span className="fs-disclosure-title">Key Takeaways</span>
                      </span>
                      <span className="fs-disclosure-right">
                        <span className="fs-mini-badge">
                          <span className="fs-pill-text">
                            {activeSermon.highlights.length} point{activeSermon.highlights.length === 1 ? '' : 's'}
                          </span>
                        </span>
                        <ChevronIcon direction={showSummary ? 'up' : 'down'} size={15} />
                      </span>
                    </button>
                    {showSummary && (
                      <div id="fs-summary-panel" className="fs-disclosure-panel">
                        <ul className="fs-highlights fs-highlights--embedded" aria-label="Key takeaways">
                          {activeSermon.highlights.map((point, idx) => (
                            <li key={idx}>
                              <HonorificText text={point} />
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {activeSermon.paragraphs.length > 0 && (
                  <div className="fs-disclosure">
                    <button
                      type="button"
                      className={`fs-disclosure-btn${showFullSynopsis ? ' fs-disclosure-btn--open' : ''}`}
                      aria-expanded={showFullSynopsis}
                      aria-controls="fs-synopsis-panel"
                      onClick={() => setShowFullSynopsis((p) => !p)}
                    >
                      <span className="fs-disclosure-left">
                        <AppIcon name="book" size={15} className="fs-disclosure-icon" />
                        <span className="fs-disclosure-title">Full Official Synopsis</span>
                      </span>
                      <span className="fs-disclosure-right">
                        <span className="fs-mini-badge">
                          <span className="fs-pill-text">~{synopsisMinutes} min read</span>
                        </span>
                        <ChevronIcon direction={showFullSynopsis ? 'up' : 'down'} size={15} />
                      </span>
                    </button>
                    {showFullSynopsis && (
                      <section
                        id="fs-synopsis-panel"
                        className="fs-disclosure-panel fs-synopsis-wrap--embedded"
                        aria-label="Full official Friday Sermon synopsis"
                      >
                        <div className="fs-synopsis-head">
                          <span className="fs-kicker">Official English Synopsis</span>
                          <div className="fs-reading-size" role="group" aria-label="Text size">
                            <button
                              type="button"
                              className={`fs-size-btn${!readingLarge ? ' fs-size-btn--active' : ''}`}
                              aria-pressed={!readingLarge}
                              onClick={() => onSetReadingLarge(false)}
                            >
                              Standard
                            </button>
                            <button
                              type="button"
                              className={`fs-size-btn${readingLarge ? ' fs-size-btn--active' : ''}`}
                              aria-pressed={readingLarge}
                              onClick={() => onSetReadingLarge(true)}
                            >
                              Larger
                            </button>
                          </div>
                        </div>
                        <div className={`fs-synopsis-body${readingLarge ? ' fs-synopsis-body--large' : ''}`}>
                          {activeSermon.paragraphs.map((para, idx) => (
                            <p key={idx}>
                              <HonorificText text={para} />
                            </p>
                          ))}
                        </div>
                        <p className="fs-synopsis-note">
                          Source: official English synopsis published by{' '}
                          <a
                            href={activeSermon.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="fs-text-link"
                          >
                            Al Islam ↗
                          </a>
                          .
                        </p>
                      </section>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </article>
      ) : (
        <div className="fs-state-card" role="alert">
          Unable to load the latest Friday Sermon right now. Visit{' '}
          <a href={alIslamUrl} target="_blank" rel="noopener noreferrer" className="fs-text-link">
            Al Islam ↗
          </a>{' '}
          or{' '}
          <a href={mtaLiveUrl} target="_blank" rel="noopener noreferrer" className="fs-text-link">
            MTA International ↗
          </a>
          .
        </div>
      )}

      {/* Recent Weekly Sermons */}
      {(recentSermons.length > 0 || pendingFriday) && (
        <section className="fs-weeks-block" aria-label="Recent weekly Friday Sermons">
          <div className="fs-weeks-head">
            <span className="fs-kicker">Recent Weeks</span>
            <span className="fs-sync-note">
              {formatRelativeSyncTime(latestMeta?.lastCheckedAt)}
            </span>
          </div>
          <div className="fs-weeks-strip" role="listbox" aria-label="Select a Friday Sermon week">
            {pendingFriday && (
              <button
                key={`pending-${pendingFriday.sermonDate}`}
                type="button"
                role="option"
                aria-selected={isPendingSelected}
                className={`fs-week-card fs-week-card--pending${
                  isPendingSelected ? ' fs-week-card--active' : ''
                }`}
                onClick={onSelectPending}
              >
                <span className="fs-week-date">
                  <span className="fs-pending-dot" aria-hidden="true" />
                  Awaiting Upload · {pendingFriday.shortDate}
                </span>
                <span className="fs-week-title">Friday Sermon summary coming soon</span>
              </button>
            )}

            {recentSermons.map((item, idx) => {
              const isSelected = !isPendingSelected && selectedDate === item.sermonDate;
              const isLatestPill = !pendingFriday && idx === 0;
              const isPrevTop = Boolean(pendingFriday && idx === 0);
              const weekProg = sermonAudio.getSavedProgress(item.sermonDate);
              const weekListen = sermonAudio.getListenRecord(item.sermonDate);
              const weekCount = weekListen?.listenCount ?? 0;
              const weekPct =
                weekProg && weekProg.duration > 0
                  ? Math.min(100, Math.max(4, Math.round((weekProg.currentTime / weekProg.duration) * 100)))
                  : weekProg
                    ? 12
                    : 0;

              return (
                <button
                  key={item.sermonDate}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`fs-week-card${isSelected ? ' fs-week-card--active' : ''}`}
                  onClick={() => onSelectSermon(item.sermonDate)}
                >
                  <span className="fs-week-date">
                    {isLatestPill && <span className="fs-live-dot" aria-hidden="true" />}
                    {isLatestPill
                      ? `Latest · ${item.shortDate}`
                      : isPrevTop
                        ? `Previous · ${item.shortDate}`
                        : item.displayDate}
                  </span>
                  <span className="fs-week-title">
                    <HonorificText text={item.title} />
                  </span>
                  {(weekCount > 0 || weekProg) && (
                    <span
                      className={`fs-week-meta${weekCount > 0 ? ' fs-week-meta--listened' : ''}`}
                    >
                      {weekCount > 0 ? (
                        <>
                          <AppIcon name="check" size={11} strokeWidth={2.7} />
                          <span>
                            {weekProg
                              ? `${formatSermonListenLabel(weekCount, true)} · ${formatSermonTime(weekProg.currentTime)}`
                              : formatSermonListenLabel(weekCount)}
                          </span>
                        </>
                      ) : (
                        weekProg && <span>Paused · {formatSermonTime(weekProg.currentTime)}</span>
                      )}
                    </span>
                  )}
                  {weekPct > 0 && (
                    <span className="fs-week-progress" aria-hidden="true">
                      <span
                        className="fs-week-progress-fill"
                        style={{ width: `${weekPct}%` }}
                      />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Collapsed-by-default Archive & Saved Sermons */}
      <div className="fs-disclosure-card">
        <button
          type="button"
          className={`fs-fs4kids-toggle${archiveOpen ? ' fs-fs4kids-toggle--open' : ''}`}
          aria-expanded={archiveOpen}
          aria-controls="fs-archive-panel"
          onClick={() => setArchiveOpen((prev) => !prev)}
        >
          <span className="fs-fs4kids-toggle-left">
            <span className="fs-fs4kids-toggle-icon" aria-hidden="true">
              <AppIcon name="search" size={17} />
            </span>
            <span className="fs-fs4kids-toggle-copy">
              <span className="fs-fs4kids-toggle-title">Archive &amp; Saved Sermons</span>
              <span className="fs-fs4kids-toggle-sub">
                Search 2003–present or revisit saved sermons
              </span>
            </span>
          </span>
          <span className="fs-fs4kids-toggle-right">
            <span className="fs-mini-badge">
              <span className="fs-pill-text">
                {bookmarks.length > 0 ? `${bookmarks.length} saved` : '2003–Present'}
              </span>
            </span>
            <ChevronIcon direction={archiveOpen ? 'up' : 'down'} size={16} />
          </span>
        </button>

        {archiveOpen && (
          <div id="fs-archive-panel" className="fs-fs4kids-panel">
            <SermonArchiveSection
              embedded
              activeSermonDate={activeSermon?.sermonDate ?? selectedDate}
              bookmarks={bookmarks}
              onSelectSermon={(dateISO) => onSelectSermon(dateISO, true)}
              onToggleBookmark={onToggleBookmark}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export default ListenView;
