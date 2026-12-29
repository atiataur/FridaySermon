import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchFridaySermonByDate,
  fetchKidsSermonEpisodes,
  fetchLatestFridaySermon,
  formatRelativeSyncTime,
  getExpectedLatestFridayUK,
  type KidsSermonEpisode,
  type LiveFridaySermonData,
  type LiveFridaySermonMeta,
  type RecentFridaySermonItem,
} from './services/fridaySermonService';
import {
  SermonAudioProvider,
  formatSermonListenLabel,
  formatSermonTime,
  useSermonAudio,
  type SermonAudioLang,
} from './context/SermonAudioContext';
import { ProfileProvider, useProfiles } from './context/ProfileContext';
import { SermonAudioPlayer, StickySermonPlayerBar } from './components/SermonAudioPlayer';
import { SermonPopoutPlayer } from './components/SermonPopoutPlayer';
import { MtaBrandMark } from './components/MtaBrandMark';
import { KidsFamilySection } from './components/KidsFamilySection';
import { SermonArchiveSection } from './components/SermonArchiveSection';
import { ProfileModal } from './components/ProfileModal';
import { AppIcon, ChevronIcon, HonorificText } from './components/ui';

type ThemeMode = 'dark' | 'light';

const THEME_STORAGE_KEY = 'fs_theme_v1';
const PROFILE_NUDGE_DISMISSED_KEY = 'fs_profile_nudge_dismissed_v1';

const MTA_LIVE_URL = 'https://www.mta.tv/event/ocCjXDrMo7WZkmL2tdzThkA/live-friday-sermon-khutbah';
const MTA_KIDS_DEFAULT_URL = 'https://www.mta.tv/brand/715/friday-sermon-4-kids';
const ALISLAM_URL = 'https://www.alislam.org/friday-sermon/';
const ALHAKAM_URL = 'https://www.alhakam.org/category/friday-sermon/';
const ATFAL_QUIZ_URL = 'https://atfalusa.org/friday-sermon-quiz/';
const NASIRAT_QUIZ_URL = 'https://nasirat.org/weekly-friday-sermon-quiz/';
const COMPANIONS_313_URL = 'https://www.313companions.org/';
const WAQF_APP_URL = 'https://mywaqf.vercel.app';

function readTheme(): ThemeMode {
  try {
    const val = window.localStorage.getItem(THEME_STORAGE_KEY);
    return val === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

function readNudgeDismissed(): boolean {
  try {
    return window.localStorage.getItem(PROFILE_NUDGE_DISMISSED_KEY) === 'true';
  } catch {
    return false;
  }
}

function getProfileInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 1).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

function getInitialDateFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const param = new URLSearchParams(window.location.search).get('date')?.trim() ?? '';
  return /^\d{4}-\d{2}-\d{2}$/.test(param) ? param : null;
}

function syncUrlDateParam(dateISO: string | null, isLatest: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (!dateISO || isLatest) {
      url.searchParams.delete('date');
    } else {
      url.searchParams.set('date', dateISO);
    }
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore history API restrictions
  }
}

function FridaySermonWorkspace() {
  const {
    activeProfile,
    isDefaultGuestOnly,
    toggleBookmark,
    setReadingLarge,
  } = useProfiles();
  const sermonAudio = useSermonAudio();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const fetchSeqRef = useRef<number>(0);

  const [theme, setTheme] = useState<ThemeMode>(readTheme);
  const [profileModalOpen, setProfileModalOpen] = useState<boolean>(false);
  const [profileModalView, setProfileModalView] = useState<'list' | 'create'>('list');
  const [nudgeDismissed, setNudgeDismissed] = useState<boolean>(readNudgeDismissed);

  const bookmarks = activeProfile.data.bookmarks;
  const readingLarge = activeProfile.data.readingLarge;

  const [latestSermon, setLatestSermon] = useState<LiveFridaySermonData | null>(null);
  const [latestMeta, setLatestMeta] = useState<LiveFridaySermonMeta | null>(null);
  const [recentSermons, setRecentSermons] = useState<readonly RecentFridaySermonItem[]>([]);
  const [loadingLatest, setLoadingLatest] = useState<boolean>(true);

  const [selectedDate, setSelectedDate] = useState<string | null>(getInitialDateFromUrl);
  const [viewedSermon, setViewedSermon] = useState<LiveFridaySermonData | null>(null);
  const [loadingSelected, setLoadingSelected] = useState<boolean>(false);
  const [selectedError, setSelectedError] = useState<string | null>(null);
  const [showFullSynopsis, setShowFullSynopsis] = useState<boolean>(false);

  const [kidsEpisodes, setKidsEpisodes] = useState<readonly KidsSermonEpisode[]>([]);
  const [kidsBrandUrl, setKidsBrandUrl] = useState<string>(MTA_KIDS_DEFAULT_URL);
  const [kidsLoading, setKidsLoading] = useState<boolean>(true);

  const [shareCopied, setShareCopied] = useState<boolean>(false);
  const shareTimerRef = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    return () => {
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
    };
  }, []);

  const hasGuestActivity =
    Object.keys(activeProfile.data.progressByDate).length > 0 ||
    Object.keys(activeProfile.data.listenHistoryByDate).length > 0 ||
    activeProfile.data.bookmarks.length > 0 ||
    Object.keys(activeProfile.data.quizHistory).length > 0;
  const showProfileNudge = isDefaultGuestOnly && hasGuestActivity && !nudgeDismissed;

  const openProfileModal = (view: 'list' | 'create' = 'list') => {
    setProfileModalView(view);
    setProfileModalOpen(true);
  };

  const dismissProfileNudge = () => {
    setNudgeDismissed(true);
    try {
      window.localStorage.setItem(PROFILE_NUDGE_DISMISSED_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
  };

  const loadSermonByDate = useCallback(
    async (
      dateISO: string,
      options?: { scrollToStage?: boolean; latestRef?: LiveFridaySermonData | null }
    ) => {
      const refLatest = options?.latestRef !== undefined ? options.latestRef : latestSermon;
      setSelectedDate(dateISO);
      setSelectedError(null);
      setShowFullSynopsis(false);

      const isLatestMatch = Boolean(refLatest && dateISO === refLatest.sermonDate);
      syncUrlDateParam(dateISO, isLatestMatch);

      if (options?.scrollToStage && stageRef.current) {
        stageRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }

      if (isLatestMatch && refLatest) {
        fetchSeqRef.current += 1;
        setViewedSermon(refLatest);
        setLoadingSelected(false);
        return;
      }

      const seq = ++fetchSeqRef.current;
      setLoadingSelected(true);
      const data = await fetchFridaySermonByDate(dateISO);
      if (seq !== fetchSeqRef.current) return;
      setLoadingSelected(false);
      if (data) {
        setViewedSermon(data);
      } else {
        setSelectedError('Could not load that Friday Sermon from Al Islam right now.');
      }
    },
    [latestSermon]
  );

  // Initial load: latest sermon + optional ?date= deep-link + MTA FS4KIDS feed
  useEffect(() => {
    let active = true;
    const urlDate = getInitialDateFromUrl();

    setLoadingLatest(true);
    void fetchLatestFridaySermon().then((payload) => {
      if (!active) return;
      setLoadingLatest(false);
      if (payload?.available && payload.sermon) {
        setLatestSermon(payload.sermon);
        setLatestMeta(payload.meta);
        setRecentSermons(
          payload.recentSermons.length > 0
            ? payload.recentSermons
            : [
                {
                  sermonDate: payload.sermon.sermonDate,
                  displayDate: payload.sermon.displayDate,
                  shortDate: payload.sermon.shortDate,
                  title: payload.sermon.title,
                  sourceUrl: payload.sermon.sourceUrl,
                },
              ]
        );
        if (urlDate && urlDate !== payload.sermon.sermonDate) {
          void loadSermonByDate(urlDate, { latestRef: payload.sermon });
        } else {
          setSelectedDate(payload.sermon.sermonDate);
          setViewedSermon(payload.sermon);
        }
      } else if (urlDate) {
        void loadSermonByDate(urlDate, { latestRef: null });
      }
    });

    setKidsLoading(true);
    void fetchKidsSermonEpisodes().then((res) => {
      if (!active) return;
      setKidsLoading(false);
      if (res) {
        setKidsBrandUrl(res.brandUrl || MTA_KIDS_DEFAULT_URL);
        setKidsEpisodes(res.episodes);
      }
    });

    return () => {
      active = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const expectedFriday = getExpectedLatestFridayUK();
  const pendingFriday =
    latestMeta?.pendingFridaySermon ??
    (latestSermon && latestSermon.sermonDate < expectedFriday.sermonDate ? expectedFriday : null);
  const isPendingSelected = Boolean(pendingFriday && selectedDate === pendingFriday.sermonDate);
  const activeSermon = isPendingSelected ? null : viewedSermon ?? latestSermon;
  const isLatestSelected = Boolean(
    activeSermon && latestSermon && activeSermon.sermonDate === latestSermon.sermonDate
  );

  const effectiveAudioLang: SermonAudioLang | null =
    activeSermon && sermonAudio.track?.sermonDate === activeSermon.sermonDate
      ? sermonAudio.track.lang
      : null;
  const activeAudioUrl =
    effectiveAudioLang === 'en'
      ? activeSermon?.audioEnUrl ?? null
      : effectiveAudioLang === 'ur'
        ? activeSermon?.audioUrUrl ?? null
        : null;

  const handleToggleAudio = (lang: SermonAudioLang) => {
    if (!activeSermon) return;
    const targetUrl = lang === 'en' ? activeSermon.audioEnUrl : activeSermon.audioUrUrl;
    if (!targetUrl) return;
    if (effectiveAudioLang === lang) {
      sermonAudio.stopAndClose();
      return;
    }
    if (sermonAudio.track && sermonAudio.track.sermonDate === activeSermon.sermonDate) {
      sermonAudio.switchLanguage(lang);
      return;
    }
    sermonAudio.playTrack(
      {
        sermonDate: activeSermon.sermonDate,
        displayDate: activeSermon.displayDate,
        shortDate: activeSermon.shortDate,
        title: activeSermon.title,
        lang,
        audioUrl: targetUrl,
        audioEnUrl: activeSermon.audioEnUrl,
        audioUrUrl: activeSermon.audioUrUrl,
        sourceUrl: activeSermon.sourceUrl,
      },
      { autoPlay: true }
    );
  };

  const handleToggleBookmark = (item: RecentFridaySermonItem) => {
    toggleBookmark(item);
  };

  const handleShare = async () => {
    if (!activeSermon) return;
    const shareUrl = `${window.location.origin}/?date=${encodeURIComponent(activeSermon.sermonDate)}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const input = document.createElement('input');
        input.value = shareUrl;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        input.remove();
      }
      setShareCopied(true);
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShareCopied(false), 2200);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleJumpHome = () => {
    if (latestSermon) {
      void loadSermonByDate(latestSermon.sermonDate, { scrollToStage: true });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleOpenFromDock = () => {
    if (sermonAudio.track?.sermonDate) {
      void loadSermonByDate(sermonAudio.track.sermonDate, { scrollToStage: true });
    } else {
      stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const isActiveSaved = Boolean(
    activeSermon && bookmarks.some((b) => b.sermonDate === activeSermon.sermonDate)
  );
  const savedActiveProgress = activeSermon
    ? sermonAudio.getSavedProgress(activeSermon.sermonDate)
    : null;
  const activeListenCount = activeSermon
    ? sermonAudio.getListenRecord(activeSermon.sermonDate)?.listenCount ?? 0
    : 0;

  return (
    <div className="fs-app">
      <header className="fs-header">
        <div className="fs-header-inner">
          <MtaBrandMark onClick={handleJumpHome} />

          <nav className="fs-nav" aria-label="Primary sections">
            <a href="#listen-read" className="fs-nav-link">
              Listen &amp; Read
            </a>
            <a href="#kids-family" className="fs-nav-link">
              Kids &amp; Family
            </a>
            <a href="#archive" className="fs-nav-link">
              Archive
            </a>
          </nav>

          <div className="fs-header-actions">
            <button
              type="button"
              className="fs-profile-trigger"
              aria-label={`Active profile: ${activeProfile.name}. Open profiles`}
              title={`Profile: ${activeProfile.name}`}
              onClick={() => openProfileModal('list')}
            >
              <span
                className={`fs-avatar-dot fs-avatar--${activeProfile.color}`}
                aria-hidden="true"
              >
                {getProfileInitials(activeProfile.name)}
              </span>
              <span className="fs-profile-trigger-name">{activeProfile.name}</span>
              <ChevronIcon direction="down" size={13} className="fs-profile-trigger-caret" />
            </button>
            <button
              type="button"
              className="fs-icon-circle-btn"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            >
              <AppIcon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
            </button>
            <a
              href={MTA_LIVE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary fs-mta-live-btn"
              aria-label="Watch Friday Sermon live on MTA International"
            >
              <span className="fs-live-dot" aria-hidden="true" />
              <span className="fs-mta-live-label">MTA Live</span>
              <AppIcon name="external-link" size={13} />
            </a>
          </div>
        </div>
      </header>

      <main className="fs-main">
        {/* Main Broadcast Stage */}
        <div id="listen-read" ref={stageRef} className="fs-stage">
          {showProfileNudge && (
            <div className="fs-profile-nudge" role="status">
              <div className="fs-profile-nudge-copy">
                <AppIcon name="user" size={15} className="fs-profile-nudge-icon" />
                <span>
                  Create a profile to keep your resume points, saved sermons &amp; quiz scores separate on this device.
                </span>
              </div>
              <div className="fs-profile-nudge-actions">
                <button
                  type="button"
                  className="btn btn-primary fs-btn-sm"
                  onClick={() => openProfileModal('create')}
                >
                  Create Profile
                </button>
                <button
                  type="button"
                  className="fs-icon-only-btn"
                  aria-label="Dismiss profile reminder"
                  onClick={dismissProfileNudge}
                >
                  <AppIcon name="close" size={15} />
                </button>
              </div>
            </div>
          )}
          {(recentSermons.length > 0 || pendingFriday) && (
            <section className="fs-weeks-block" aria-label="Recent weekly Friday Sermons">
              <div className="fs-weeks-head">
                <span className="fs-kicker">Latest &amp; Recent Weeks</span>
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
                    onClick={() => {
                      fetchSeqRef.current += 1;
                      setSelectedDate(pendingFriday.sermonDate);
                      setLoadingSelected(false);
                      setSelectedError(null);
                      setShowFullSynopsis(false);
                    }}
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
                      onClick={() => void loadSermonByDate(item.sermonDate)}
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
                  <a href={ALISLAM_URL} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
                    Check Al Islam ↗
                  </a>
                  <a href={MTA_LIVE_URL} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
                    Watch on MTA ↗
                  </a>
                  {latestSermon && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void loadSermonByDate(latestSermon.sermonDate)}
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
                  onClick={() => void loadSermonByDate(latestSermon.sermonDate)}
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
                        handleToggleBookmark({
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
                      onClick={() => void handleShare()}
                    >
                      <AppIcon name={shareCopied ? 'check' : 'share'} size={14} />
                      <span>{shareCopied ? 'Copied link' : 'Share'}</span>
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

                {activeSermon.highlights.length > 0 && (
                  <ul className="fs-highlights" aria-label="Key takeaways">
                    {activeSermon.highlights.map((point, idx) => (
                      <li key={idx}>
                        <HonorificText text={point} />
                      </li>
                    ))}
                  </ul>
                )}

                <div className="fs-hero-actions">
                  {activeSermon.audioEnUrl && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      aria-pressed={effectiveAudioLang === 'en'}
                      onClick={() => handleToggleAudio('en')}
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
                      onClick={() => handleToggleAudio('ur')}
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
                  {activeSermon.paragraphs.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      aria-expanded={showFullSynopsis}
                      onClick={() => setShowFullSynopsis((p) => !p)}
                    >
                      <AppIcon name="book" size={15} />
                      <span>{showFullSynopsis ? 'Hide Synopsis' : 'Read Full Synopsis'}</span>
                    </button>
                  )}
                  {(activeSermon.mtaUrl || activeSermon.youtubeUrl) && (
                    <a
                      href={activeSermon.mtaUrl || activeSermon.youtubeUrl || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary"
                    >
                      <AppIcon name="video" size={15} />
                      <span>{activeSermon.mtaUrl ? 'Watch on MTA ↗' : 'Watch Video ↗'}</span>
                    </a>
                  )}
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
                    onChangeLang={(nextLang) => {
                      const nextUrl =
                        nextLang === 'en' ? activeSermon.audioEnUrl : activeSermon.audioUrUrl;
                      if (!nextUrl) return;
                      if (sermonAudio.track && sermonAudio.track.sermonDate === activeSermon.sermonDate) {
                        sermonAudio.switchLanguage(nextLang);
                      } else {
                        sermonAudio.playTrack(
                          {
                            sermonDate: activeSermon.sermonDate,
                            displayDate: activeSermon.displayDate,
                            shortDate: activeSermon.shortDate,
                            title: activeSermon.title,
                            lang: nextLang,
                            audioUrl: nextUrl,
                            audioEnUrl: activeSermon.audioEnUrl,
                            audioUrUrl: activeSermon.audioUrUrl,
                            sourceUrl: activeSermon.sourceUrl,
                          },
                          { autoPlay: sermonAudio.isPlaying }
                        );
                      }
                    }}
                    onHide={() => {}}
                  />
                )}

                {showFullSynopsis && activeSermon.paragraphs.length > 0 && (
                  <section className="fs-synopsis-wrap" aria-label="Full official Friday Sermon synopsis">
                    <div className="fs-synopsis-head">
                      <span className="fs-kicker">Official English Synopsis</span>
                      <div className="fs-reading-size" role="group" aria-label="Text size">
                        <button
                          type="button"
                          className={`fs-size-btn${!readingLarge ? ' fs-size-btn--active' : ''}`}
                          aria-pressed={!readingLarge}
                          onClick={() => setReadingLarge(false)}
                        >
                          Standard
                        </button>
                        <button
                          type="button"
                          className={`fs-size-btn${readingLarge ? ' fs-size-btn--active' : ''}`}
                          aria-pressed={readingLarge}
                          onClick={() => setReadingLarge(true)}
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
            </article>
          ) : (
            <div className="fs-state-card" role="alert">
              Unable to load the latest Friday Sermon right now. Visit{' '}
              <a href={ALISLAM_URL} target="_blank" rel="noopener noreferrer" className="fs-text-link">
                Al Islam ↗
              </a>{' '}
              or{' '}
              <a href={MTA_LIVE_URL} target="_blank" rel="noopener noreferrer" className="fs-text-link">
                MTA International ↗
              </a>
              .
            </div>
          )}
        </div>

        {/* Kids & Family Section */}
        <KidsFamilySection
          activeSermon={activeSermon}
          latestSermon={latestSermon}
          kidsEpisodes={kidsEpisodes}
          kidsBrandUrl={kidsBrandUrl}
          kidsLoading={kidsLoading}
        />

        {/* Yearly Archive & Bookmarks */}
        <SermonArchiveSection
          activeSermonDate={activeSermon?.sermonDate ?? selectedDate}
          bookmarks={bookmarks}
          onSelectSermon={(dateISO) => void loadSermonByDate(dateISO, { scrollToStage: true })}
          onToggleBookmark={handleToggleBookmark}
        />

        {/* Official Portals */}
        <section className="fs-portals-card" aria-label="Official portals and companion links">
          <span className="fs-kicker">Official Portals &amp; Further Reading</span>
          <div className="fs-portals-grid">
            <a href="https://www.mta.tv/brand/2/friday-sermon" target="_blank" rel="noopener noreferrer" className="fs-portal-link">
              <span>MTA International</span>
              <span className="fs-portal-tag">Video ↗</span>
            </a>
            <a href={ALISLAM_URL} target="_blank" rel="noopener noreferrer" className="fs-portal-link">
              <span>Al Islam Sermons</span>
              <span className="fs-portal-tag">Official ↗</span>
            </a>
            <a href={ALHAKAM_URL} target="_blank" rel="noopener noreferrer" className="fs-portal-link">
              <span>Al Hakam</span>
              <span className="fs-portal-tag">Summaries ↗</span>
            </a>
            <a href={ATFAL_QUIZ_URL} target="_blank" rel="noopener noreferrer" className="fs-portal-link">
              <span>Atfal USA Quiz</span>
              <span className="fs-portal-tag">Weekly ↗</span>
            </a>
            <a href={NASIRAT_QUIZ_URL} target="_blank" rel="noopener noreferrer" className="fs-portal-link">
              <span>Nasirat USA Quiz</span>
              <span className="fs-portal-tag">Weekly ↗</span>
            </a>
            <a href={COMPANIONS_313_URL} target="_blank" rel="noopener noreferrer" className="fs-portal-link">
              <span>313 Companions</span>
              <span className="fs-portal-tag">Series ↗</span>
            </a>
          </div>
        </section>
      </main>

      <footer className="fs-footer">
        <div className="fs-footer-inner">
          <p className="fs-footer-copy">
            Unofficial companion reader bringing together weekly Friday Sermons from Al Islam and MTA International for adults, families, and children. Audio, transcripts, captions, and video remain the property of their official publishers.
          </p>
          <div className="fs-footer-links">
            <a href={MTA_LIVE_URL} target="_blank" rel="noopener noreferrer">
              MTA.tv ↗
            </a>
            <a href={ALISLAM_URL} target="_blank" rel="noopener noreferrer">
              AlIslam.org ↗
            </a>
            <a href={WAQF_APP_URL} target="_blank" rel="noopener noreferrer">
              Waqf-e-Nau at Home ↗
            </a>
          </div>
        </div>
      </footer>

      <StickySermonPlayerBar onOpenSermonView={handleOpenFromDock} />
      <SermonPopoutPlayer />
      <ProfileModal
        open={profileModalOpen}
        initialView={profileModalView}
        onClose={() => setProfileModalOpen(false)}
      />
    </div>
  );
}

export function App() {
  return (
    <ProfileProvider>
      <SermonAudioProvider>
        <FridaySermonWorkspace />
      </SermonAudioProvider>
    </ProfileProvider>
  );
}

export default App;
