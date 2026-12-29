import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchFridaySermonByDate,
  fetchKidsSermonEpisodes,
  fetchLatestFridaySermon,
  getExpectedLatestFridayUK,
  type KidsSermonEpisode,
  type LiveFridaySermonData,
  type LiveFridaySermonMeta,
  type RecentFridaySermonItem,
} from './services/fridaySermonService';
import {
  SermonAudioProvider,
  useSermonAudio,
  type SermonAudioLang,
} from './context/SermonAudioContext';
import { ProfileProvider, useProfiles } from './context/ProfileContext';
import { StickySermonPlayerBar } from './components/SermonAudioPlayer';
import { SermonPopoutPlayer } from './components/SermonPopoutPlayer';
import { MtaBrandMark } from './components/MtaBrandMark';
import { ListenView } from './components/ListenView';
import { WatchView } from './components/WatchView';
import { QuizView } from './components/QuizView';
import { AboutView } from './components/AboutView';
import { ProfileModal } from './components/ProfileModal';
import { AppIcon, ChevronIcon, type AppIconName } from './components/ui';

type ThemeMode = 'dark' | 'light';
type AppTab = 'listen' | 'watch' | 'quiz' | 'about';

const TAB_ITEMS: readonly { id: AppTab; label: string; icon: AppIconName }[] = [
  { id: 'listen', label: 'Listen', icon: 'headphones' },
  { id: 'watch', label: 'Watch', icon: 'video' },
  { id: 'quiz', label: 'Quiz', icon: 'quiz' },
  { id: 'about', label: 'About', icon: 'info' },
];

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

function getInitialTabFromUrl(): AppTab {
  if (typeof window === 'undefined') return 'listen';
  const params = new URLSearchParams(window.location.search);
  const dateParam = params.get('date')?.trim() ?? '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) return 'listen';
  const raw = params.get('tab')?.trim().toLowerCase() ?? '';
  if (raw === 'watch' || raw === 'quiz' || raw === 'about') return raw;
  return 'listen';
}

function syncUrlParams(updates: { tab?: AppTab; dateISO?: string | null; isLatest?: boolean }): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (updates.tab !== undefined) {
      if (updates.tab === 'listen') {
        url.searchParams.delete('tab');
      } else {
        url.searchParams.set('tab', updates.tab);
      }
    }
    if (updates.dateISO !== undefined) {
      if (!updates.dateISO || updates.isLatest) {
        url.searchParams.delete('date');
      } else {
        url.searchParams.set('date', updates.dateISO);
      }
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
  const [activeTab, setActiveTab] = useState<AppTab>(getInitialTabFromUrl);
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

  const switchTab = useCallback((nextTab: AppTab, options?: { scrollTop?: boolean }) => {
    setActiveTab(nextTab);
    syncUrlParams({ tab: nextTab });
    if (options?.scrollTop !== false) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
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

      const isLatestMatch = Boolean(refLatest && dateISO === refLatest.sermonDate);
      syncUrlParams({ dateISO, isLatest: isLatestMatch });

      if (options?.scrollToStage) {
        if (stageRef.current) {
          stageRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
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

  const handleChangeAudioLang = (nextLang: SermonAudioLang) => {
    if (!activeSermon) return;
    const nextUrl = nextLang === 'en' ? activeSermon.audioEnUrl : activeSermon.audioUrUrl;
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
    setActiveTab('listen');
    syncUrlParams({ tab: 'listen' });
    if (latestSermon) {
      void loadSermonByDate(latestSermon.sermonDate, { scrollToStage: true });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleOpenFromDock = () => {
    setActiveTab('listen');
    syncUrlParams({ tab: 'listen' });
    if (sermonAudio.track?.sermonDate) {
      void loadSermonByDate(sermonAudio.track.sermonDate, { scrollToStage: true });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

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

          <div className="fs-tabs" role="tablist" aria-label="Main views">
            {TAB_ITEMS.map((tab) => {
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`fs-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={`fs-panel-${tab.id}`}
                  className={`fs-tab${isSelected ? ' fs-tab--active' : ''}`}
                  onClick={() => switchTab(tab.id)}
                >
                  <AppIcon name={tab.icon} size={15} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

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
        <div
          id={`fs-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`fs-tab-${activeTab}`}
          className="fs-tabpanel"
        >
          {activeTab === 'listen' && (
            <ListenView
              stageRef={stageRef}
              showProfileNudge={showProfileNudge}
              onOpenCreateProfile={() => openProfileModal('create')}
              onDismissProfileNudge={dismissProfileNudge}
              loadingLatest={loadingLatest}
              loadingSelected={loadingSelected}
              selectedError={selectedError}
              isPendingSelected={isPendingSelected}
              pendingFriday={pendingFriday}
              activeSermon={activeSermon}
              latestSermon={latestSermon}
              latestMeta={latestMeta}
              recentSermons={recentSermons}
              selectedDate={selectedDate}
              isLatestSelected={isLatestSelected}
              bookmarks={bookmarks}
              readingLarge={readingLarge}
              onSetReadingLarge={setReadingLarge}
              onToggleBookmark={toggleBookmark}
              onSelectSermon={(dateISO, scroll) =>
                void loadSermonByDate(dateISO, { scrollToStage: scroll })
              }
              onSelectPending={() => {
                if (!pendingFriday) return;
                fetchSeqRef.current += 1;
                setSelectedDate(pendingFriday.sermonDate);
                setLoadingSelected(false);
                setSelectedError(null);
              }}
              onOpenWatchTab={() => switchTab('watch')}
              shareCopied={shareCopied}
              onShare={() => void handleShare()}
              effectiveAudioLang={effectiveAudioLang}
              activeAudioUrl={activeAudioUrl}
              savedActiveProgress={savedActiveProgress}
              activeListenCount={activeListenCount}
              onToggleAudio={handleToggleAudio}
              onChangeAudioLang={handleChangeAudioLang}
              alIslamUrl={ALISLAM_URL}
              mtaLiveUrl={MTA_LIVE_URL}
            />
          )}

          {activeTab === 'watch' && (
            <WatchView
              activeSermon={activeSermon}
              latestSermon={latestSermon}
              kidsEpisodes={kidsEpisodes}
              kidsBrandUrl={kidsBrandUrl}
              kidsLoading={kidsLoading}
              mtaLiveUrl={MTA_LIVE_URL}
            />
          )}

          {activeTab === 'quiz' && (
            <QuizView
              activeSermon={activeSermon}
              latestSermon={latestSermon}
              atfalQuizUrl={ATFAL_QUIZ_URL}
              nasiratQuizUrl={NASIRAT_QUIZ_URL}
            />
          )}

          {activeTab === 'about' && (
            <AboutView
              onOpenProfiles={() => openProfileModal('list')}
              mtaLiveUrl={MTA_LIVE_URL}
              alIslamUrl={ALISLAM_URL}
              alHakamUrl={ALHAKAM_URL}
              companions313Url={COMPANIONS_313_URL}
              waqfAppUrl={WAQF_APP_URL}
            />
          )}
        </div>
      </main>

      <footer className="fs-footer">
        <div className="fs-footer-inner fs-footer-inner--slim">
          <span className="fs-footer-brand">Friday Sermon · MTA &amp; Al Islam Companion</span>
          <div className="fs-footer-links">
            <a href={MTA_LIVE_URL} target="_blank" rel="noopener noreferrer">
              MTA.tv ↗
            </a>
            <a href={ALISLAM_URL} target="_blank" rel="noopener noreferrer">
              AlIslam.org ↗
            </a>
            <button
              type="button"
              className="fs-footer-tab-btn"
              onClick={() => switchTab('about')}
            >
              About
            </button>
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
