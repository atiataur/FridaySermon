// src/context/SermonAudioContext.tsx — Persistent Global Friday Sermon Audio Engine
// Keeps a single <audio> instance alive across tab/page navigation so switching away
// from Explore -> Friday Sermons seamlessly transitions playback into a sticky bottom dock,
// and remembers playback position (zero-PII localStorage) so families resume where they left off.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  fetchFridaySermonCaptions,
  type SermonCaptionsResponse,
} from '../services/fridaySermonService';
import {
  isDesktopPopoutSupported,
  isDocumentPipAvailable,
  openSermonPopoutWindow,
  type SermonPopoutHandle,
  type SermonPopoutMode,
} from '../utils/sermonPopoutWindow';

export type SermonAudioLang = 'en' | 'ur';
export type SermonCaptionsStatus = 'idle' | 'loading' | 'ready' | 'pending' | 'unavailable';
export const SERMON_PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const;
export type SermonPlaybackRate = (typeof SERMON_PLAYBACK_RATES)[number];

export interface SyncedCaptionCue {
  id: number;
  start: number;
  end: number;
  text: string;
}

const SERMON_PROGRESS_STORAGE_KEY = 'fs_sermon_progress_v1';
const SERMON_HISTORY_STORAGE_KEY = 'fs_sermon_history_v1';
const SERMON_RATE_STORAGE_KEY = 'fs_sermon_rate_v1';
const SERMON_CAPTION_OFFSET_STORAGE_KEY = 'fs_sermon_caption_offset_v2';
const MAX_SAVED_SERMONS = 12;
const MAX_SAVED_HISTORY = 200;
const MIN_RESUME_SECONDS = 5;
const MIN_COMPLETION_DURATION_SECONDS = 30;
const COMPLETION_THRESHOLD_RATIO = 0.98;
const COMPLETION_TAIL_SECONDS = 15;
const REARM_REPLAY_MAX_RATIO = 0.85;
const REARM_REPLAY_TAIL_MARGIN_SECONDS = 60;

export interface SavedSermonProgress {
  sermonDate: string;
  currentTime: number;
  duration: number;
  lang: SermonAudioLang;
  updatedAt: number;
}

export interface SermonListenRecord {
  sermonDate: string;
  listenCount: number;
  lastCompletedAt: number;
  lastCompletedLang: SermonAudioLang;
}

export interface SermonJustCompletedEvent {
  sermonDate: string;
  listenCount: number;
  completedAt: number;
}

export function formatSermonListenLabel(listenCount: number, compact = false): string {
  const n = Math.floor(listenCount);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n === 1) return 'Listened';
  return compact ? `Listened ${n}×` : `Listened ${n} times`;
}

export interface SermonAudioTrack {
  sermonDate: string;
  displayDate: string;
  shortDate: string;
  title: string;
  lang: SermonAudioLang;
  audioUrl: string;
  audioEnUrl: string | null;
  audioUrUrl: string | null;
  sourceUrl: string;
}

export interface SermonAudioContextValue {
  track: SermonAudioTrack | null;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  playbackRate: SermonPlaybackRate;
  isMuted: boolean;
  error: string | null;
  isInlineVisible: boolean;
  resumedFromSeconds: number | null;
  progressByDate: Readonly<Record<string, SavedSermonProgress>>;
  getSavedProgress: (sermonDate: string) => SavedSermonProgress | null;
  listenHistoryByDate: Readonly<Record<string, SermonListenRecord>>;
  getListenRecord: (sermonDate: string) => SermonListenRecord | null;
  justCompletedSermon: SermonJustCompletedEvent | null;
  dismissJustCompleted: () => void;
  playTrack: (
    nextTrack: SermonAudioTrack,
    options?: { autoPlay?: boolean; startFromBeginning?: boolean }
  ) => void;
  switchLanguage: (lang: SermonAudioLang) => void;
  togglePlay: () => void;
  pause: () => void;
  seek: (seconds: number) => void;
  skipBy: (deltaSeconds: number) => void;
  restartFromBeginning: () => void;
  setPlaybackRate: (rate: SermonPlaybackRate) => void;
  cyclePlaybackRate: () => void;
  toggleMute: () => void;
  stopAndClose: () => void;
  registerInlinePlayer: () => () => void;
  // Synced English Captions (collapsed by default via CC toggle)
  captionsOpen: boolean;
  setCaptionsOpen: (open: boolean) => void;
  toggleCaptions: () => void;
  captionsStatus: SermonCaptionsStatus;
  captionsData: SermonCaptionsResponse | null;
  captionOffsetAdjustment: number;
  nudgeCaptionOffset: (deltaSeconds: number) => void;
  resetCaptionOffset: () => void;
  syncedCues: readonly SyncedCaptionCue[];
  activeCueIndex: number;
  // Desktop Pop-Out Mini-Player (Document Picture-in-Picture / popup fallback)
  isPopoutOpen: boolean;
  popoutMode: SermonPopoutMode | null;
  popoutWindow: Window | null;
  popoutContainer: HTMLElement | null;
  popoutError: string | null;
  isPopoutSupported: boolean;
  isDocumentPipSupported: boolean;
  openPopout: () => Promise<void>;
  closePopout: () => void;
  togglePopout: () => void;
  expandPopoutForCaptions: () => void;
}

const SermonAudioContext = createContext<SermonAudioContextValue | null>(null);

export function formatSermonTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  if (hrs > 0) {
    return `${hrs}:${pad2(mins)}:${pad2(secs)}`;
  }
  return `${mins}:${pad2(secs)}`;
}

export function buildSermonDownloadFilename(track: SermonAudioTrack): string {
  const safeDate = track.sermonDate.replace(/[^0-9-]/g, '') || 'latest';
  const langTag = track.lang === 'ur' ? 'Urdu' : 'English';
  return `Friday-Sermon-${safeDate}-${langTag}.mp3`;
}

function isResumablePosition(currentTime: number, duration: number): boolean {
  if (!Number.isFinite(currentTime) || currentTime < MIN_RESUME_SECONDS) return false;
  if (Number.isFinite(duration) && duration > 0) {
    if (currentTime / duration >= COMPLETION_THRESHOLD_RATIO) return false;
    if (duration - currentTime <= COMPLETION_TAIL_SECONDS) return false;
  }
  return true;
}

function isCompletedPosition(currentTime: number, duration: number): boolean {
  if (!Number.isFinite(duration) || duration < MIN_COMPLETION_DURATION_SECONDS) return false;
  if (!Number.isFinite(currentTime)) return false;
  return (
    currentTime / duration >= COMPLETION_THRESHOLD_RATIO ||
    duration - currentTime <= COMPLETION_TAIL_SECONDS
  );
}

function isBelowRearmThreshold(currentTime: number, duration: number): boolean {
  if (!Number.isFinite(duration) || duration < MIN_COMPLETION_DURATION_SECONDS) return false;
  if (!Number.isFinite(currentTime)) return false;
  const threshold = Math.min(
    duration * REARM_REPLAY_MAX_RATIO,
    Math.max(0, duration - REARM_REPLAY_TAIL_MARGIN_SECONDS)
  );
  return currentTime < threshold;
}

function readStoredProgressMap(): Record<string, SavedSermonProgress> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SERMON_PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, SavedSermonProgress> = {};
    for (const [dateKey, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !val || typeof val !== 'object') continue;
      const rec = val as Record<string, unknown>;
      const ct = typeof rec.currentTime === 'number' && Number.isFinite(rec.currentTime) ? rec.currentTime : 0;
      const dur = typeof rec.duration === 'number' && Number.isFinite(rec.duration) ? rec.duration : 0;
      const lang: SermonAudioLang = rec.lang === 'ur' ? 'ur' : 'en';
      const updatedAt =
        typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt) ? rec.updatedAt : 0;
      if (isResumablePosition(ct, dur)) {
        out[dateKey] = {
          sermonDate: dateKey,
          currentTime: Math.floor(ct),
          duration: Math.floor(dur),
          lang,
          updatedAt,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeStoredProgressMap(map: Record<string, SavedSermonProgress>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(map)
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, MAX_SAVED_SERMONS);
    const trimmed: Record<string, SavedSermonProgress> = {};
    for (const [k, v] of entries) {
      trimmed[k] = v;
    }
    window.localStorage.setItem(SERMON_PROGRESS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

function readStoredListenHistory(): Record<string, SermonListenRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SERMON_HISTORY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, SermonListenRecord> = {};
    for (const [dateKey, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !val || typeof val !== 'object') continue;
      const rec = val as Record<string, unknown>;
      const listenCount =
        typeof rec.listenCount === 'number' && Number.isFinite(rec.listenCount)
          ? Math.floor(rec.listenCount)
          : 0;
      const lastCompletedAt =
        typeof rec.lastCompletedAt === 'number' && Number.isFinite(rec.lastCompletedAt)
          ? rec.lastCompletedAt
          : 0;
      const lastCompletedLang: SermonAudioLang = rec.lastCompletedLang === 'ur' ? 'ur' : 'en';
      if (listenCount > 0) {
        out[dateKey] = {
          sermonDate: dateKey,
          listenCount,
          lastCompletedAt,
          lastCompletedLang,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeStoredListenHistory(map: Record<string, SermonListenRecord>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(map)
      .sort((a, b) => b[1].lastCompletedAt - a[1].lastCompletedAt)
      .slice(0, MAX_SAVED_HISTORY);
    const trimmed: Record<string, SermonListenRecord> = {};
    for (const [k, v] of entries) {
      trimmed[k] = v;
    }
    window.localStorage.setItem(SERMON_HISTORY_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

function readStoredPlaybackRate(): SermonPlaybackRate {
  if (typeof window === 'undefined') return 1;
  try {
    const raw = Number(window.localStorage.getItem(SERMON_RATE_STORAGE_KEY));
    if (SERMON_PLAYBACK_RATES.includes(raw as SermonPlaybackRate)) {
      return raw as SermonPlaybackRate;
    }
  } catch {
    // Ignore storage restriction
  }
  return 1;
}

function writeStoredPlaybackRate(rate: SermonPlaybackRate): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SERMON_RATE_STORAGE_KEY, String(rate));
  } catch {
    // Ignore storage restriction
  }
}

function readStoredCaptionOffsets(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SERMON_CAPTION_OFFSET_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!/^\d{4}-\d{2}-\d{2}:(?:en|ur)$/.test(key)) continue;
      if (typeof val === 'number' && Number.isFinite(val) && val >= -600 && val <= 600 && val !== 0) {
        out[key] = Math.round(val * 10) / 10;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeStoredCaptionOffset(
  sermonDate: string,
  lang: SermonAudioLang,
  offsetSeconds: number
): void {
  if (typeof window === 'undefined' || !/^\d{4}-\d{2}-\d{2}$/.test(sermonDate)) return;
  const storageKey = `${sermonDate}:${lang}`;
  try {
    const current = readStoredCaptionOffsets();
    const clamped = Math.max(-600, Math.min(600, Math.round(offsetSeconds * 10) / 10));
    if (clamped === 0) {
      delete current[storageKey];
    } else {
      delete current[storageKey];
      current[storageKey] = clamped;
    }
    const keys = Object.keys(current);
    const trimmedKeys = keys.slice(Math.max(0, keys.length - MAX_SAVED_SERMONS * 2));
    const trimmed: Record<string, number> = {};
    for (const k of trimmedKeys) {
      trimmed[k] = current[k]!;
    }
    window.localStorage.setItem(SERMON_CAPTION_OFFSET_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

export function SermonAudioProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [track, setTrack] = useState<SermonAudioTrack | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [playbackRate, setPlaybackRateState] = useState<SermonPlaybackRate>(readStoredPlaybackRate);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [inlineMountCount, setInlineMountCount] = useState<number>(0);
  const [resumedFromSeconds, setResumedFromSeconds] = useState<number | null>(null);
  const [progressByDate, setProgressByDate] = useState<Record<string, SavedSermonProgress>>(
    readStoredProgressMap
  );
  const [listenHistoryByDate, setListenHistoryByDate] = useState<Record<string, SermonListenRecord>>(
    readStoredListenHistory
  );
  const [justCompletedSermon, setJustCompletedSermon] = useState<SermonJustCompletedEvent | null>(
    null
  );
  // Synced English Captions state (strictly collapsed by default)
  const [captionsOpen, setCaptionsOpenState] = useState<boolean>(false);
  const [captionsStatus, setCaptionsStatus] = useState<SermonCaptionsStatus>('idle');
  const [captionsData, setCaptionsData] = useState<SermonCaptionsResponse | null>(null);
  const [loadedCaptionsDate, setLoadedCaptionsDate] = useState<string | null>(null);
  const [captionOffsetAdjustment, setCaptionOffsetAdjustment] = useState<number>(0);

  // Desktop Pop-Out Mini-Player state
  const popoutHandleRef = useRef<SermonPopoutHandle | null>(null);
  const preCaptionsInnerHeightRef = useRef<number | null>(null);
  const lastSyncedCaptionsRef = useRef<boolean | null>(null);
  const [popoutMode, setPopoutMode] = useState<SermonPopoutMode | null>(null);
  const [popoutWindow, setPopoutWindow] = useState<Window | null>(null);
  const [popoutContainer, setPopoutContainer] = useState<HTMLElement | null>(null);
  const [popoutError, setPopoutError] = useState<string | null>(null);
  const [isPopoutSupported, setIsPopoutSupported] = useState<boolean>(() =>
    isDesktopPopoutSupported()
  );
  const isDocumentPipSupported = useMemo(() => isDocumentPipAvailable(), []);
  const isPopoutOpen = popoutContainer !== null;

  const trackRef = useRef<SermonAudioTrack | null>(track);
  trackRef.current = track;
  const currentTimeRef = useRef<number>(currentTime);
  currentTimeRef.current = currentTime;
  const playbackRateRef = useRef<SermonPlaybackRate>(playbackRate);
  playbackRateRef.current = playbackRate;
  const isMutedRef = useRef<boolean>(isMuted);
  isMutedRef.current = isMuted;
  const progressByDateRef = useRef<Record<string, SavedSermonProgress>>(progressByDate);
  progressByDateRef.current = progressByDate;
  const listenHistoryByDateRef = useRef<Record<string, SermonListenRecord>>(listenHistoryByDate);
  listenHistoryByDateRef.current = listenHistoryByDate;
  const completedRunSermonRef = useRef<string | null>(null);
  const pendingResumeTimeRef = useRef<number | null>(null);
  const lastPersistMsRef = useRef<number>(0);

  const isInlineVisible = inlineMountCount > 0;
  const isStickyDockActive = track !== null;

  const clearSavedProgressForDate = useCallback((sermonDate: string) => {
    const prevMap = progressByDateRef.current;
    if (!prevMap[sermonDate]) return;
    const nextMap = { ...prevMap };
    delete nextMap[sermonDate];
    progressByDateRef.current = nextMap;
    setProgressByDate(nextMap);
    writeStoredProgressMap(nextMap);
  }, []);

  const recordSermonCompletion = useCallback(
    (sermonDate: string, lang: SermonAudioLang) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(sermonDate)) return;
      if (completedRunSermonRef.current === sermonDate) {
        clearSavedProgressForDate(sermonDate);
        return;
      }
      completedRunSermonRef.current = sermonDate;
      const now = Date.now();
      const prevMap = listenHistoryByDateRef.current;
      const existing = prevMap[sermonDate];
      const nextCount = (existing?.listenCount ?? 0) + 1;
      const nextRecord: SermonListenRecord = {
        sermonDate,
        listenCount: nextCount,
        lastCompletedAt: now,
        lastCompletedLang: lang,
      };
      const nextMap = { ...prevMap, [sermonDate]: nextRecord };
      listenHistoryByDateRef.current = nextMap;
      setListenHistoryByDate(nextMap);
      writeStoredListenHistory(nextMap);
      setJustCompletedSermon({
        sermonDate,
        listenCount: nextCount,
        completedAt: now,
      });
      clearSavedProgressForDate(sermonDate);
    },
    [clearSavedProgressForDate]
  );

  const dismissJustCompleted = useCallback(() => {
    setJustCompletedSermon(null);
  }, []);

  const persistProgressForCurrent = useCallback(
    (force = false) => {
      const active = trackRef.current;
      const el = audioRef.current;
      if (!active || !el) return;
      // Do not overwrite saved progress with 0 while a pending seek/resume is still loading
      if (pendingResumeTimeRef.current !== null) return;

      const now = Date.now();
      if (!force && now - lastPersistMsRef.current < 3000) return;
      lastPersistMsRef.current = now;

      const ct = Number.isFinite(el.currentTime) ? el.currentTime : 0;
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
      const prevMap = progressByDateRef.current;

      if (isResumablePosition(ct, dur)) {
        const nextEntry: SavedSermonProgress = {
          sermonDate: active.sermonDate,
          currentTime: Math.floor(ct),
          duration: Math.floor(dur),
          lang: active.lang,
          updatedAt: now,
        };
        const existing = prevMap[active.sermonDate];
        if (
          existing &&
          Math.abs(existing.currentTime - nextEntry.currentTime) < 2 &&
          existing.duration === nextEntry.duration &&
          existing.lang === nextEntry.lang
        ) {
          return;
        }
        const nextMap = { ...prevMap, [active.sermonDate]: nextEntry };
        progressByDateRef.current = nextMap;
        setProgressByDate(nextMap);
        writeStoredProgressMap(nextMap);
      } else if (isCompletedPosition(ct, dur)) {
        recordSermonCompletion(active.sermonDate, active.lang);
      }
    },
    [recordSermonCompletion]
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (isStickyDockActive) {
      document.documentElement.dataset.sermonDock = 'open';
    } else {
      delete document.documentElement.dataset.sermonDock;
    }
    return () => {
      delete document.documentElement.dataset.sermonDock;
    };
  }, [isStickyDockActive]);

  // Flush playback position if the user closes or backgrounds the tab
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleFlush = () => persistProgressForCurrent(true);
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        persistProgressForCurrent(true);
      }
    };
    window.addEventListener('beforeunload', handleFlush);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('beforeunload', handleFlush);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [persistProgressForCurrent]);

  const applyPendingResume = useCallback((el: HTMLAudioElement) => {
    const targetSec = pendingResumeTimeRef.current;
    if (targetSec === null || targetSec <= 0) return;
    if (el.readyState < 1) return;
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
    if (dur > 0 && targetSec / dur >= COMPLETION_THRESHOLD_RATIO) {
      pendingResumeTimeRef.current = null;
      setResumedFromSeconds(null);
      return;
    }
    try {
      const clamped = dur > 0 ? Math.min(targetSec, Math.max(0, dur - 2)) : targetSec;
      el.currentTime = clamped;
      setCurrentTime(clamped);
      currentTimeRef.current = clamped;
      // Clear pending target once the browser actually accepts the seek
      if (Math.abs(el.currentTime - clamped) <= 2.5) {
        pendingResumeTimeRef.current = null;
      }
    } catch {
      // Wait for canplay if metadata seek isn't ready yet
    }
  }, []);

  const ensureAudioElement = useCallback((): HTMLAudioElement | null => {
    if (typeof window === 'undefined') return null;
    if (audioRef.current) return audioRef.current;

    const el = new Audio();
    el.preload = 'metadata';
    el.playbackRate = playbackRateRef.current;
    el.muted = isMutedRef.current;

    el.addEventListener('play', () => {
      setIsPlaying(true);
      setError(null);
    });
    el.addEventListener('playing', () => {
      setIsPlaying(true);
      setIsBuffering(false);
      setError(null);
      applyPendingResume(el);
    });
    el.addEventListener('pause', () => {
      setIsPlaying(false);
      setIsBuffering(false);
      persistProgressForCurrent(true);
    });
    el.addEventListener('waiting', () => {
      setIsBuffering(true);
    });
    el.addEventListener('canplay', () => {
      setIsBuffering(false);
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setDuration(el.duration);
      }
      applyPendingResume(el);
    });
    el.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setDuration(el.duration);
      }
      el.playbackRate = playbackRateRef.current;
      applyPendingResume(el);
    });
    el.addEventListener('durationchange', () => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setDuration(el.duration);
      }
    });
    el.addEventListener('timeupdate', () => {
      if (pendingResumeTimeRef.current !== null) {
        applyPendingResume(el);
        return;
      }
      if (Number.isFinite(el.currentTime)) {
        const active = trackRef.current;
        if (
          active &&
          completedRunSermonRef.current === active.sermonDate &&
          isBelowRearmThreshold(el.currentTime, el.duration)
        ) {
          completedRunSermonRef.current = null;
          setJustCompletedSermon((prev) =>
            prev && prev.sermonDate === active.sermonDate ? null : prev
          );
        }
        setCurrentTime(el.currentTime);
        currentTimeRef.current = el.currentTime;
        persistProgressForCurrent(false);
      }
    });
    el.addEventListener('ended', () => {
      setIsPlaying(false);
      setIsBuffering(false);
      setResumedFromSeconds(null);
      const active = trackRef.current;
      if (active) {
        recordSermonCompletion(active.sermonDate, active.lang);
      }
    });
    el.addEventListener('error', () => {
      setIsPlaying(false);
      setIsBuffering(false);
      setError('Unable to stream this recording directly. Use Download MP3 or open on Al Islam.');
    });

    audioRef.current = el;
    return el;
  }, [applyPendingResume, persistProgressForCurrent, recordSermonCompletion]);

  useEffect(() => {
    return () => {
      persistProgressForCurrent(true);
      const el = audioRef.current;
      if (el) {
        el.pause();
        el.removeAttribute('src');
        el.load();
        audioRef.current = null;
      }
    };
  }, [persistProgressForCurrent]);

  const getSavedProgress = useCallback(
    (sermonDate: string): SavedSermonProgress | null => {
      const saved = progressByDate[sermonDate];
      if (!saved || !isResumablePosition(saved.currentTime, saved.duration)) return null;
      return saved;
    },
    [progressByDate]
  );

  const getListenRecord = useCallback(
    (sermonDate: string): SermonListenRecord | null => {
      const record = listenHistoryByDate[sermonDate];
      if (!record || record.listenCount <= 0) return null;
      return record;
    },
    [listenHistoryByDate]
  );

  const playTrack = useCallback(
    (
      nextTrack: SermonAudioTrack,
      options?: { autoPlay?: boolean; startFromBeginning?: boolean }
    ) => {
      const autoPlay = options?.autoPlay ?? true;
      const startFromBeginning = options?.startFromBeginning ?? false;
      const el = ensureAudioElement();
      const prev = trackRef.current;
      const isSameSource = prev && prev.audioUrl === nextTrack.audioUrl;
      const isSameSermonLangSwitch =
        Boolean(prev && prev.sermonDate === nextTrack.sermonDate && !isSameSource);

      // Capture live position BEFORE pausing/loading a new language file
      const livePosBeforeSwitch = isSameSermonLangSwitch
        ? Math.max(
            Number.isFinite(el?.currentTime) ? el!.currentTime : 0,
            pendingResumeTimeRef.current ?? 0,
            currentTimeRef.current
          )
        : 0;

      // Flush previous sermon progress before switching to a different sermon
      if (prev && prev.sermonDate !== nextTrack.sermonDate) {
        persistProgressForCurrent(true);
        completedRunSermonRef.current = null;
        setJustCompletedSermon(null);
      }

      setTrack(nextTrack);
      trackRef.current = nextTrack;
      setError(null);

      if (!el) return;

      if (!isSameSource) {
        if (!isSameSermonLangSwitch) {
          completedRunSermonRef.current = null;
          setJustCompletedSermon(null);
        }
        el.pause();
        const saved = startFromBeginning ? null : progressByDateRef.current[nextTrack.sermonDate] ?? null;
        const resumeSec =
          saved && isResumablePosition(saved.currentTime, saved.duration)
            ? saved.currentTime
            : null;
        const carryOverSameSermonSec =
          !startFromBeginning && isSameSermonLangSwitch && livePosBeforeSwitch >= 0.5
            ? Math.floor(livePosBeforeSwitch)
            : null;
        const effectiveResume = carryOverSameSermonSec ?? resumeSec;

        pendingResumeTimeRef.current = effectiveResume;
        setResumedFromSeconds(
          !isSameSermonLangSwitch && effectiveResume !== null ? effectiveResume : null
        );
        setCurrentTime(effectiveResume ?? 0);
        currentTimeRef.current = effectiveResume ?? 0;
        if (!isSameSermonLangSwitch) {
          setDuration(saved?.duration ?? 0);
        }
        el.src = nextTrack.audioUrl;
        el.playbackRate = playbackRateRef.current;
        el.muted = isMutedRef.current;
        el.load();
      } else if (startFromBeginning || el.ended) {
        completedRunSermonRef.current = null;
        setJustCompletedSermon((cur) =>
          cur && cur.sermonDate === nextTrack.sermonDate ? null : cur
        );
        pendingResumeTimeRef.current = null;
        setResumedFromSeconds(null);
        if (startFromBeginning) {
          clearSavedProgressForDate(nextTrack.sermonDate);
        }
        try {
          el.currentTime = 0;
          setCurrentTime(0);
          currentTimeRef.current = 0;
        } catch {
          // Ignore seek before metadata
        }
      }

      if (autoPlay) {
        setIsBuffering(true);
        const playPromise = el.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            setIsBuffering(false);
            setIsPlaying(false);
          });
        }
      }
    },
    [clearSavedProgressForDate, ensureAudioElement, persistProgressForCurrent]
  );

  const switchLanguage = useCallback(
    (lang: SermonAudioLang) => {
      const current = trackRef.current;
      if (!current || current.lang === lang) return;
      const nextUrl = lang === 'en' ? current.audioEnUrl : current.audioUrUrl;
      if (!nextUrl) return;
      const wasPlaying = audioRef.current ? !audioRef.current.paused : false;
      playTrack(
        {
          ...current,
          lang,
          audioUrl: nextUrl,
        },
        { autoPlay: wasPlaying }
      );
    },
    [playTrack]
  );

  const togglePlay = useCallback(() => {
    const current = trackRef.current;
    const el = ensureAudioElement();
    if (!current || !el) return;

    if (!el.src || el.src !== current.audioUrl) {
      el.src = current.audioUrl;
      el.playbackRate = playbackRateRef.current;
      el.muted = isMutedRef.current;
      el.load();
    }

    if (el.paused) {
      const isAtEnd =
        el.ended ||
        (Number.isFinite(el.duration) &&
          el.duration >= MIN_COMPLETION_DURATION_SECONDS &&
          el.currentTime >= el.duration - 2);
      if (isAtEnd) {
        completedRunSermonRef.current = null;
        setJustCompletedSermon((cur) =>
          cur && cur.sermonDate === current.sermonDate ? null : cur
        );
        pendingResumeTimeRef.current = null;
        setResumedFromSeconds(null);
        try {
          el.currentTime = 0;
          setCurrentTime(0);
          currentTimeRef.current = 0;
        } catch {
          // Ignore seek before metadata
        }
      }
      setError(null);
      setIsBuffering(true);
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          setIsBuffering(false);
          setIsPlaying(false);
        });
      }
    } else {
      el.pause();
    }
  }, [ensureAudioElement]);

  const pause = useCallback(() => {
    const el = audioRef.current;
    if (el && !el.paused) {
      el.pause();
    }
  }, []);

  const seek = useCallback(
    (seconds: number) => {
      const el = audioRef.current;
      if (!el) return;
      const maxSec = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
      const clamped = Math.max(0, maxSec > 0 ? Math.min(seconds, maxSec) : seconds);
      if (el.readyState < 1) {
        pendingResumeTimeRef.current = clamped;
        setCurrentTime(clamped);
        currentTimeRef.current = clamped;
        if (clamped < MIN_RESUME_SECONDS) {
          setResumedFromSeconds(null);
        }
        return;
      }
      pendingResumeTimeRef.current = null;
      try {
        el.currentTime = clamped;
        setCurrentTime(clamped);
        currentTimeRef.current = clamped;
        if (clamped < MIN_RESUME_SECONDS) {
          setResumedFromSeconds(null);
        }
        const active = trackRef.current;
        if (
          active &&
          completedRunSermonRef.current === active.sermonDate &&
          isBelowRearmThreshold(clamped, maxSec)
        ) {
          completedRunSermonRef.current = null;
          setJustCompletedSermon((cur) =>
            cur && cur.sermonDate === active.sermonDate ? null : cur
          );
        }
        persistProgressForCurrent(true);
      } catch {
        // Ignore seek before metadata is loaded
      }
    },
    [persistProgressForCurrent]
  );

  const skipBy = useCallback(
    (deltaSeconds: number) => {
      const el = audioRef.current;
      if (!el) return;
      const base = Number.isFinite(el.currentTime) ? el.currentTime : currentTime;
      seek(base + deltaSeconds);
    },
    [currentTime, seek]
  );

  const restartFromBeginning = useCallback(() => {
    const active = trackRef.current;
    const el = audioRef.current;
    completedRunSermonRef.current = null;
    if (active) {
      setJustCompletedSermon((cur) =>
        cur && cur.sermonDate === active.sermonDate ? null : cur
      );
      clearSavedProgressForDate(active.sermonDate);
    }
    pendingResumeTimeRef.current = null;
    setResumedFromSeconds(null);
    if (!el) return;
    try {
      el.currentTime = 0;
      setCurrentTime(0);
      currentTimeRef.current = 0;
    } catch {
      // Ignore seek before metadata
    }
    if (el.paused && active) {
      setIsBuffering(true);
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          setIsBuffering(false);
          setIsPlaying(false);
        });
      }
    }
  }, [clearSavedProgressForDate]);

  const setPlaybackRate = useCallback((rate: SermonPlaybackRate) => {
    setPlaybackRateState(rate);
    playbackRateRef.current = rate;
    writeStoredPlaybackRate(rate);
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
    }
  }, []);

  const cyclePlaybackRate = useCallback(() => {
    const currentIdx = SERMON_PLAYBACK_RATES.indexOf(playbackRateRef.current);
    const nextIdx = (currentIdx + 1) % SERMON_PLAYBACK_RATES.length;
    setPlaybackRate(SERMON_PLAYBACK_RATES[nextIdx] ?? 1);
  }, [setPlaybackRate]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      isMutedRef.current = next;
      if (audioRef.current) {
        audioRef.current.muted = next;
      }
      return next;
    });
  }, []);

  const captionsOpenRef = useRef<boolean>(captionsOpen);
  captionsOpenRef.current = captionsOpen;

  const closePopout = useCallback(() => {
    const handle = popoutHandleRef.current;
    if (handle) {
      popoutHandleRef.current = null;
      handle.close();
    }
    preCaptionsInnerHeightRef.current = null;
    lastSyncedCaptionsRef.current = null;
    setPopoutWindow(null);
    setPopoutContainer(null);
    setPopoutMode(null);
  }, []);

  const syncPopoutHeightForCaptions = useCallback((nextOpen: boolean) => {
    const handle = popoutHandleRef.current;
    if (!handle) return;
    lastSyncedCaptionsRef.current = nextOpen;
    const curH =
      typeof handle.win.innerHeight === 'number' && Number.isFinite(handle.win.innerHeight)
        ? handle.win.innerHeight
        : 0;
    if (nextOpen) {
      if (curH === 0 || curH < 360) {
        preCaptionsInnerHeightRef.current = curH > 0 ? curH : 186;
        handle.resizeHeight(480);
      }
      return;
    }
    const restoreH = preCaptionsInnerHeightRef.current ?? 186;
    preCaptionsInnerHeightRef.current = null;
    if (curH === 0 || curH > restoreH + 20) {
      handle.resizeHeight(restoreH);
    }
  }, []);

  const expandPopoutForCaptions = useCallback(() => {
    const handle = popoutHandleRef.current;
    if (!handle) return;
    if (preCaptionsInnerHeightRef.current === null) {
      const curH =
        typeof handle.win.innerHeight === 'number' && Number.isFinite(handle.win.innerHeight)
          ? handle.win.innerHeight
          : 0;
      preCaptionsInnerHeightRef.current = curH > 0 ? curH : 186;
    }
    lastSyncedCaptionsRef.current = true;
    handle.resizeHeight(480);
  }, []);

  const openPopout = useCallback(async () => {
    setPopoutError(null);
    if (popoutHandleRef.current) {
      try {
        popoutHandleRef.current.win.focus();
      } catch {
        // Ignore focus error
      }
      return;
    }
    const initialCaptionsOpen = captionsOpenRef.current;
    const handle = await openSermonPopoutWindow({
      width: 420,
      height: initialCaptionsOpen ? 480 : 186,
      onClose: () => {
        popoutHandleRef.current = null;
        preCaptionsInnerHeightRef.current = null;
        lastSyncedCaptionsRef.current = null;
        setPopoutWindow(null);
        setPopoutContainer(null);
        setPopoutMode(null);
      },
    });
    if (!handle) {
      setPopoutError(
        'Pop-out window was blocked by your browser. Allow pop-ups for this site or use Chrome/Edge for always-on-top Picture-in-Picture.'
      );
      return;
    }
    popoutHandleRef.current = handle;
    preCaptionsInnerHeightRef.current = null;
    lastSyncedCaptionsRef.current = initialCaptionsOpen;
    setPopoutWindow(handle.win);
    setPopoutMode(handle.mode);
    setPopoutContainer(handle.container);
  }, []);

  const togglePopout = useCallback(() => {
    if (popoutHandleRef.current) {
      closePopout();
    } else {
      void openPopout();
    }
  }, [closePopout, openPopout]);

  const setCaptionsOpen = useCallback(
    (open: boolean) => {
      syncPopoutHeightForCaptions(open);
      setCaptionsOpenState(open);
    },
    [syncPopoutHeightForCaptions]
  );

  const toggleCaptions = useCallback(() => {
    const nextOpen = !captionsOpenRef.current;
    syncPopoutHeightForCaptions(nextOpen);
    setCaptionsOpenState(nextOpen);
  }, [syncPopoutHeightForCaptions]);

  const nudgeCaptionOffset = useCallback((deltaSeconds: number) => {
    setCaptionOffsetAdjustment((prev) => {
      const next = Math.max(-600, Math.min(600, Math.round((prev + deltaSeconds) * 10) / 10));
      const active = trackRef.current;
      if (active?.sermonDate) {
        writeStoredCaptionOffset(active.sermonDate, active.lang, next);
      }
      return next;
    });
  }, []);

  const resetCaptionOffset = useCallback(() => {
    setCaptionOffsetAdjustment(0);
    const active = trackRef.current;
    if (active?.sermonDate) {
      writeStoredCaptionOffset(active.sermonDate, active.lang, 0);
    }
  }, []);

  // Track viewport changes for desktop pop-out button visibility
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const syncSupport = () => setIsPopoutSupported(isDesktopPopoutSupported());
    window.addEventListener('resize', syncSupport);
    return () => window.removeEventListener('resize', syncSupport);
  }, []);

  // Close pop-out window on provider unmount
  useEffect(() => {
    return () => {
      if (popoutHandleRef.current) {
        const h = popoutHandleRef.current;
        popoutHandleRef.current = null;
        h.close();
      }
    };
  }, []);

  // Guarded fallback sync if captionsOpen changes outside setCaptionsOpen/toggleCaptions
  useEffect(() => {
    if (popoutHandleRef.current && lastSyncedCaptionsRef.current !== captionsOpen) {
      syncPopoutHeightForCaptions(captionsOpen);
    }
  }, [captionsOpen, syncPopoutHeightForCaptions]);

  // Restore saved manual sync offset when switching sermon dates or languages
  const activeSermonDate = track?.sermonDate ?? null;
  const activeLang = track?.lang ?? null;
  useEffect(() => {
    if (!activeSermonDate || !activeLang) {
      setCaptionOffsetAdjustment(0);
      return;
    }
    const savedOffsets = readStoredCaptionOffsets();
    setCaptionOffsetAdjustment(savedOffsets[`${activeSermonDate}:${activeLang}`] ?? 0);
  }, [activeSermonDate, activeLang]);

  // Clear stale captions payload when switching sermon dates
  useEffect(() => {
    if (!activeSermonDate) {
      setCaptionsData(null);
      setLoadedCaptionsDate(null);
      setCaptionsStatus('idle');
      return;
    }
    if (loadedCaptionsDate && loadedCaptionsDate !== activeSermonDate) {
      setCaptionsData(null);
      setLoadedCaptionsDate(null);
      setCaptionsStatus('idle');
    }
  }, [activeSermonDate, loadedCaptionsDate]);

  // Lazily fetch official MTA English WebVTT captions only when CC is toggled on
  useEffect(() => {
    if (!captionsOpen || !activeSermonDate) return undefined;
    if (loadedCaptionsDate === activeSermonDate && captionsStatus !== 'idle') return undefined;

    let cancelled = false;
    setCaptionsStatus('loading');
    void fetchFridaySermonCaptions(activeSermonDate).then((res) => {
      if (cancelled) return;
      setLoadedCaptionsDate(activeSermonDate);
      if (!res) {
        setCaptionsData(null);
        setCaptionsStatus('unavailable');
        return;
      }
      setCaptionsData(res);
      if (res.available && res.cues.length > 0) {
        setCaptionsStatus('ready');
      } else if (res.pending) {
        setCaptionsStatus('pending');
      } else {
        setCaptionsStatus('unavailable');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [captionsOpen, activeSermonDate, loadedCaptionsDate, captionsStatus]);

  // Tail-anchor MTA WebVTT cues to the closing Khutbah verse so variable pre-sermon trims
  // and MTA's ~5s outro bumper never skew alignment against Al Islam MP3 audio, and apply
  // the detected English voiceover body onset delta only to the body when playing English.
  const syncedCues = useMemo<readonly SyncedCaptionCue[]>(() => {
    if (!captionsData?.available || !Array.isArray(captionsData.cues) || captionsData.cues.length === 0) {
      return [];
    }
    const lastCue = captionsData.cues[captionsData.cues.length - 1];
    const sermonEnd =
      typeof captionsData.sermonEndSeconds === 'number' &&
      Number.isFinite(captionsData.sermonEndSeconds) &&
      captionsData.sermonEndSeconds > 60
        ? captionsData.sermonEndSeconds
        : lastCue && Number.isFinite(lastCue.end)
          ? lastCue.end
          : 0;
    const isEnglishTrack = activeLang === 'en';
    const rawServerAudioDur = isEnglishTrack
      ? captionsData.alIslamEnAudioDurationSeconds ?? captionsData.alIslamAudioDurationSeconds
      : captionsData.alIslamAudioDurationSeconds;
    const serverAudioDur =
      typeof rawServerAudioDur === 'number' &&
      Number.isFinite(rawServerAudioDur) &&
      rawServerAudioDur > 60
        ? rawServerAudioDur
        : 0;
    const mtaDur =
      typeof captionsData.mtaDurationSeconds === 'number' &&
      Number.isFinite(captionsData.mtaDurationSeconds)
        ? captionsData.mtaDurationSeconds
        : 0;
    const sermonStart =
      typeof captionsData.sermonStartSeconds === 'number' &&
      Number.isFinite(captionsData.sermonStartSeconds)
        ? captionsData.sermonStartSeconds
        : 0;

    let baseAutoOffset = 0;
    if (duration > 60 && sermonEnd > duration - 15 && sermonEnd - duration < 1200) {
      baseAutoOffset = Math.max(0, sermonEnd - duration);
    } else if (serverAudioDur > 60 && sermonEnd > serverAudioDur - 15 && sermonEnd - serverAudioDur < 1200) {
      baseAutoOffset = Math.max(0, sermonEnd - serverAudioDur);
    } else if (duration > 60 && mtaDur > duration + 15 && mtaDur - duration < 1200) {
      baseAutoOffset = Math.max(0, mtaDur - 5 - duration);
    } else if (sermonStart > 30) {
      baseAutoOffset = Math.max(0, sermonStart - 1);
    }

    const fatihaEndAudio =
      typeof captionsData.fatihaEndSeconds === 'number' &&
      Number.isFinite(captionsData.fatihaEndSeconds)
        ? captionsData.fatihaEndSeconds - baseAutoOffset
        : 80;
    const closingStartAudio =
      typeof captionsData.closingKhutbahStartSeconds === 'number' &&
      Number.isFinite(captionsData.closingKhutbahStartSeconds)
        ? captionsData.closingKhutbahStartSeconds - baseAutoOffset
        : duration > 120
          ? duration - 40
          : Number.POSITIVE_INFINITY;
    const enBodyDelta =
      isEnglishTrack &&
      typeof captionsData.englishBodyDeltaSeconds === 'number' &&
      Number.isFinite(captionsData.englishBodyDeltaSeconds)
        ? captionsData.englishBodyDeltaSeconds
        : 0;

    const out: SyncedCaptionCue[] = [];
    for (let i = 0; i < captionsData.cues.length; i += 1) {
      const cue = captionsData.cues[i]!;
      const urStart = cue.start - baseAutoOffset;
      const urEnd = cue.end - baseAutoOffset;
      const inBodyForEnDelta =
        enBodyDelta !== 0 && urStart >= fatihaEndAudio - 1 && urStart < closingStartAudio - 1;
      const rawBodyStart = inBodyForEnDelta ? urStart + enBodyDelta : urStart;
      const rawBodyEnd = inBodyForEnDelta ? urEnd + enBodyDelta : urEnd;
      const clampedStart =
        inBodyForEnDelta && captionOffsetAdjustment === 0
          ? Math.max(fatihaEndAudio + 0.4, rawBodyStart)
          : rawBodyStart;
      const shiftedStart = clampedStart + captionOffsetAdjustment;
      const shiftedEnd = Math.max(clampedStart + 0.5, rawBodyEnd) + captionOffsetAdjustment;
      if (shiftedEnd <= 0.5) continue;
      out.push({
        id: i,
        start: Math.max(0, shiftedStart),
        end: Math.max(0.5, shiftedEnd),
        text: cue.text,
      });
    }
    return out;
  }, [captionsData, duration, activeLang, captionOffsetAdjustment]);

  const activeCueIndex = useMemo<number>(() => {
    if (syncedCues.length === 0) return -1;
    let found = -1;
    const probe = currentTime + 0.15;
    for (let i = 0; i < syncedCues.length; i += 1) {
      if (syncedCues[i]!.start <= probe) {
        found = i;
      } else {
        break;
      }
    }
    return found;
  }, [syncedCues, currentTime]);

  const stopAndClose = useCallback(() => {
    persistProgressForCurrent(true);
    completedRunSermonRef.current = null;
    setJustCompletedSermon(null);
    closePopout();
    setCaptionsOpenState(false);
    setPopoutError(null);
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    pendingResumeTimeRef.current = null;
    setTrack(null);
    trackRef.current = null;
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
    currentTimeRef.current = 0;
    setDuration(0);
    setResumedFromSeconds(null);
    setError(null);
  }, [closePopout, persistProgressForCurrent]);

  // OS Media Session API integration (hardware media keys, Lock Screen, macOS/Windows tray)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return undefined;
    const ms = navigator.mediaSession;
    if (!track) {
      try {
        ms.metadata = null;
        ms.playbackState = 'none';
      } catch {
        // Ignore unsupported browsers
      }
      return undefined;
    }

    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const artworkUrl = origin ? `${origin}/art/friday-sermon-mubarak.webp` : '';
      ms.metadata = new MediaMetadata({
        title: track.title,
        artist: 'Hazrat Khalifatul Masih V (aba)',
        album: `Friday Sermon · ${track.displayDate} · ${track.lang === 'en' ? 'English' : 'Urdu'}`,
        artwork: artworkUrl
          ? [{ src: artworkUrl, sizes: '512x512', type: 'image/webp' }]
          : [],
      });
    } catch {
      // Ignore MediaMetadata errors on older browsers
    }

    const safeSetHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Unsupported action on this browser
      }
    };

    safeSetHandler('play', () => togglePlay());
    safeSetHandler('pause', () => pause());
    safeSetHandler('seekbackward', (details) => {
      skipBy(-(details?.seekOffset && details.seekOffset > 0 ? details.seekOffset : 15));
    });
    safeSetHandler('seekforward', (details) => {
      skipBy(details?.seekOffset && details.seekOffset > 0 ? details.seekOffset : 15);
    });
    safeSetHandler('seekto', (details) => {
      if (typeof details?.seekTime === 'number' && Number.isFinite(details.seekTime)) {
        seek(details.seekTime);
      }
    });
    safeSetHandler('enterpictureinpicture' as MediaSessionAction, () => {
      void openPopout();
    });
    safeSetHandler('stop', () => stopAndClose());

    return () => {
      safeSetHandler('play', null);
      safeSetHandler('pause', null);
      safeSetHandler('seekbackward', null);
      safeSetHandler('seekforward', null);
      safeSetHandler('seekto', null);
      safeSetHandler('enterpictureinpicture' as MediaSessionAction, null);
      safeSetHandler('stop', null);
    };
  }, [track, togglePlay, pause, skipBy, seek, openPopout, stopAndClose]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !track) return;
    const ms = navigator.mediaSession;
    try {
      ms.playbackState = isPlaying ? 'playing' : 'paused';
      if (typeof ms.setPositionState === 'function' && duration > 0 && currentTime >= 0) {
        ms.setPositionState({
          duration,
          playbackRate,
          position: Math.min(currentTime, duration),
        });
      }
    } catch {
      // Ignore position state errors during metadata load
    }
  }, [track, isPlaying, duration, currentTime, playbackRate]);

  const registerInlinePlayer = useCallback(() => {
    setInlineMountCount((c) => c + 1);
    return () => {
      setInlineMountCount((c) => Math.max(0, c - 1));
    };
  }, []);

  const value = useMemo<SermonAudioContextValue>(
    () => ({
      track,
      isPlaying,
      isBuffering,
      currentTime,
      duration,
      playbackRate,
      isMuted,
      error,
      isInlineVisible,
      resumedFromSeconds,
      progressByDate,
      getSavedProgress,
      listenHistoryByDate,
      getListenRecord,
      justCompletedSermon,
      dismissJustCompleted,
      playTrack,
      switchLanguage,
      togglePlay,
      pause,
      seek,
      skipBy,
      restartFromBeginning,
      setPlaybackRate,
      cyclePlaybackRate,
      toggleMute,
      stopAndClose,
      registerInlinePlayer,
      captionsOpen,
      setCaptionsOpen,
      toggleCaptions,
      captionsStatus,
      captionsData,
      captionOffsetAdjustment,
      nudgeCaptionOffset,
      resetCaptionOffset,
      syncedCues,
      activeCueIndex,
      isPopoutOpen,
      popoutMode,
      popoutWindow,
      popoutContainer,
      popoutError,
      isPopoutSupported,
      isDocumentPipSupported,
      openPopout,
      closePopout,
      togglePopout,
      expandPopoutForCaptions,
    }),
    [
      track,
      isPlaying,
      isBuffering,
      currentTime,
      duration,
      playbackRate,
      isMuted,
      error,
      isInlineVisible,
      resumedFromSeconds,
      progressByDate,
      getSavedProgress,
      listenHistoryByDate,
      getListenRecord,
      justCompletedSermon,
      dismissJustCompleted,
      playTrack,
      switchLanguage,
      togglePlay,
      pause,
      seek,
      skipBy,
      restartFromBeginning,
      setPlaybackRate,
      cyclePlaybackRate,
      toggleMute,
      stopAndClose,
      registerInlinePlayer,
      captionsOpen,
      setCaptionsOpen,
      toggleCaptions,
      captionsStatus,
      captionsData,
      captionOffsetAdjustment,
      nudgeCaptionOffset,
      resetCaptionOffset,
      syncedCues,
      activeCueIndex,
      isPopoutOpen,
      popoutMode,
      popoutWindow,
      popoutContainer,
      popoutError,
      isPopoutSupported,
      isDocumentPipSupported,
      openPopout,
      closePopout,
      togglePopout,
      expandPopoutForCaptions,
    ]
  );

  return <SermonAudioContext.Provider value={value}>{children}</SermonAudioContext.Provider>;
}

export function useSermonAudio(): SermonAudioContextValue {
  const ctx = useContext(SermonAudioContext);
  if (!ctx) {
    throw new Error('useSermonAudio must be used within SermonAudioProvider');
  }
  return ctx;
}
