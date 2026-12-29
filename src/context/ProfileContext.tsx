// src/context/ProfileContext.tsx — Local-first multi-profile store for adults & children
// Zero login wall: everything saves privately on this device with JSON backup/restore.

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
import type { RecentFridaySermonItem } from '../services/fridaySermonService';
import {
  PROFILE_COLORS,
  SERMON_PLAYBACK_RATES,
  type ListenerProfile,
  type ProfileColor,
  type ProfileData,
  type ProfileQuizRecord,
  type ProfileRole,
  type SavedSermonProgress,
  type SermonAudioLang,
  type SermonListenRecord,
  type SermonPlaybackRate,
} from '../types/sermonProfile';

const PROFILES_STORAGE_KEY = 'fs_profiles_store_v1';

// Legacy single-user localStorage keys migrated once into the default Guest profile
const LEGACY_PROGRESS_KEY = 'fs_sermon_progress_v1';
const LEGACY_HISTORY_KEY = 'fs_sermon_history_v1';
const LEGACY_RATE_KEY = 'fs_sermon_rate_v1';
const LEGACY_CAPTION_OFFSET_KEY = 'fs_sermon_caption_offset_v2';
const LEGACY_BOOKMARKS_KEY = 'fs_sermon_bookmarks_v1';
const LEGACY_READING_LARGE_KEY = 'fs_reading_large_v1';

const MAX_PROFILES = 20;
const MAX_SAVED_PROGRESS = 24;
const MAX_LISTEN_HISTORY = 200;
const MAX_BOOKMARKS = 100;
const MAX_QUIZ_RECORDS = 50;
const MAX_CAPTION_OFFSETS = 48;

const MIN_RESUME_SECONDS = 5;
const COMPLETION_THRESHOLD_RATIO = 0.98;
const COMPLETION_TAIL_SECONDS = 15;

interface ProfilesStoreState {
  activeProfileId: string;
  profiles: ListenerProfile[];
}

interface ExportPayload {
  version: 1;
  exportedAt: string;
  activeProfileId: string;
  profiles: ListenerProfile[];
}

export interface CreateProfileInput {
  name: string;
  role: ProfileRole;
  color: ProfileColor;
  promoteGuestProgress?: boolean;
}

export interface UpdateProfileMetaInput {
  name?: string;
  role?: ProfileRole;
  color?: ProfileColor;
}

export type ImportProfilesResult =
  | { ok: true; count: number }
  | { ok: false; error: string };

export interface ProfileContextValue {
  profiles: readonly ListenerProfile[];
  activeProfile: ListenerProfile;
  isDefaultGuestOnly: boolean;
  selectProfile: (id: string) => void;
  createProfile: (input: CreateProfileInput) => ListenerProfile;
  updateProfileMeta: (id: string, input: UpdateProfileMetaInput) => void;
  deleteProfile: (id: string) => void;
  registerBeforeSwitch: (callback: () => void) => () => void;
  setProgressByDate: (next: Record<string, SavedSermonProgress>) => void;
  setListenHistoryByDate: (next: Record<string, SermonListenRecord>) => void;
  setPlaybackRate: (rate: SermonPlaybackRate) => void;
  setCaptionOffset: (sermonDate: string, lang: SermonAudioLang, offsetSeconds: number) => void;
  toggleBookmark: (item: RecentFridaySermonItem) => void;
  setReadingLarge: (large: boolean) => void;
  recordQuizCompletion: (quizId: string, title: string, score: number, total: number) => void;
  exportProfilesJson: () => string;
  importProfilesJson: (raw: string) => ImportProfilesResult;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isResumablePosition(currentTime: number, duration: number): boolean {
  if (!Number.isFinite(currentTime) || currentTime < MIN_RESUME_SECONDS) return false;
  if (Number.isFinite(duration) && duration > 0) {
    if (currentTime / duration >= COMPLETION_THRESHOLD_RATIO) return false;
    if (duration - currentTime <= COMPLETION_TAIL_SECONDS) return false;
  }
  return true;
}

function createEmptyProfileData(): ProfileData {
  return {
    progressByDate: {},
    listenHistoryByDate: {},
    bookmarks: [],
    quizHistory: {},
    playbackRate: 1,
    captionOffsets: {},
    readingLarge: false,
  };
}

function sanitizeProgressMap(raw: unknown): Record<string, SavedSermonProgress> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries: SavedSermonProgress[] = [];
  for (const [dateKey, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!isIsoDate(dateKey) || !val || typeof val !== 'object') continue;
    const rec = val as Record<string, unknown>;
    const ct = typeof rec.currentTime === 'number' && Number.isFinite(rec.currentTime) ? rec.currentTime : 0;
    const dur = typeof rec.duration === 'number' && Number.isFinite(rec.duration) ? rec.duration : 0;
    const lang: SermonAudioLang = rec.lang === 'ur' ? 'ur' : 'en';
    const updatedAt =
      typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt) ? rec.updatedAt : 0;
    if (isResumablePosition(ct, dur)) {
      entries.push({
        sermonDate: dateKey,
        currentTime: Math.floor(ct),
        duration: Math.floor(dur),
        lang,
        updatedAt,
      });
    }
  }
  entries.sort((a, b) => b.updatedAt - a.updatedAt);
  const out: Record<string, SavedSermonProgress> = {};
  for (const entry of entries.slice(0, MAX_SAVED_PROGRESS)) {
    out[entry.sermonDate] = entry;
  }
  return out;
}

function sanitizeListenHistory(raw: unknown): Record<string, SermonListenRecord> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries: SermonListenRecord[] = [];
  for (const [dateKey, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!isIsoDate(dateKey) || !val || typeof val !== 'object') continue;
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
      entries.push({
        sermonDate: dateKey,
        listenCount,
        lastCompletedAt,
        lastCompletedLang,
      });
    }
  }
  entries.sort((a, b) => b.lastCompletedAt - a.lastCompletedAt);
  const out: Record<string, SermonListenRecord> = {};
  for (const entry of entries.slice(0, MAX_LISTEN_HISTORY)) {
    out[entry.sermonDate] = entry;
  }
  return out;
}

function sanitizeBookmarks(raw: unknown): RecentFridaySermonItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: RecentFridaySermonItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<RecentFridaySermonItem>;
    if (!isIsoDate(rec.sermonDate) || typeof rec.title !== 'string') continue;
    if (seen.has(rec.sermonDate)) continue;
    seen.add(rec.sermonDate);
    out.push({
      sermonDate: rec.sermonDate,
      displayDate: typeof rec.displayDate === 'string' ? rec.displayDate : rec.sermonDate,
      shortDate: typeof rec.shortDate === 'string' ? rec.shortDate : rec.sermonDate,
      title: rec.title.slice(0, 260),
      sourceUrl: typeof rec.sourceUrl === 'string' ? rec.sourceUrl : '',
    });
  }
  out.sort((a, b) => (a.sermonDate < b.sermonDate ? 1 : -1));
  return out.slice(0, MAX_BOOKMARKS);
}

function sanitizeQuizHistory(raw: unknown): Record<string, ProfileQuizRecord> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries: ProfileQuizRecord[] = [];
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== 'object') continue;
    const rec = val as Record<string, unknown>;
    const quizId = typeof rec.quizId === 'string' && rec.quizId.trim() ? rec.quizId.trim().slice(0, 120) : key.slice(0, 120);
    if (!quizId) continue;
    const total =
      typeof rec.total === 'number' && Number.isFinite(rec.total) && rec.total > 0
        ? Math.floor(rec.total)
        : 0;
    if (total <= 0) continue;
    const bestScore =
      typeof rec.bestScore === 'number' && Number.isFinite(rec.bestScore)
        ? Math.max(0, Math.min(total, Math.floor(rec.bestScore)))
        : 0;
    const lastScore =
      typeof rec.lastScore === 'number' && Number.isFinite(rec.lastScore)
        ? Math.max(0, Math.min(total, Math.floor(rec.lastScore)))
        : 0;
    const attempts =
      typeof rec.attempts === 'number' && Number.isFinite(rec.attempts) && rec.attempts > 0
        ? Math.floor(rec.attempts)
        : 1;
    const lastCompletedAt =
      typeof rec.lastCompletedAt === 'number' && Number.isFinite(rec.lastCompletedAt)
        ? rec.lastCompletedAt
        : 0;
    entries.push({
      quizId,
      title: typeof rec.title === 'string' ? rec.title.slice(0, 180) : quizId,
      bestScore,
      lastScore,
      total,
      attempts,
      lastCompletedAt,
    });
  }
  entries.sort((a, b) => b.lastCompletedAt - a.lastCompletedAt);
  const out: Record<string, ProfileQuizRecord> = {};
  for (const entry of entries.slice(0, MAX_QUIZ_RECORDS)) {
    out[entry.quizId] = entry;
  }
  return out;
}

function sanitizePlaybackRate(raw: unknown): SermonPlaybackRate {
  const num = Number(raw);
  return SERMON_PLAYBACK_RATES.includes(num as SermonPlaybackRate)
    ? (num as SermonPlaybackRate)
    : 1;
}

function sanitizeCaptionOffsets(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries: Array<[string, number]> = [];
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}:(?:en|ur)$/.test(key)) continue;
    if (typeof val === 'number' && Number.isFinite(val) && val >= -600 && val <= 600 && val !== 0) {
      entries.push([key, Math.round(val * 10) / 10]);
    }
  }
  const trimmed = entries.slice(Math.max(0, entries.length - MAX_CAPTION_OFFSETS));
  const out: Record<string, number> = {};
  for (const [k, v] of trimmed) {
    out[k] = v;
  }
  return out;
}

function sanitizeProfileRole(raw: unknown): ProfileRole {
  return raw === 'child' ? 'child' : 'adult';
}

function sanitizeProfileColor(raw: unknown): ProfileColor {
  return PROFILE_COLORS.includes(raw as ProfileColor) ? (raw as ProfileColor) : 'gold';
}

function sanitizeProfileName(raw: unknown, fallback = 'Listener'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 40);
  return cleaned || fallback;
}

function sanitizeProfileData(raw: unknown): ProfileData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return createEmptyProfileData();
  const d = raw as Record<string, unknown>;
  return {
    progressByDate: sanitizeProgressMap(d.progressByDate),
    listenHistoryByDate: sanitizeListenHistory(d.listenHistoryByDate),
    bookmarks: sanitizeBookmarks(d.bookmarks),
    quizHistory: sanitizeQuizHistory(d.quizHistory),
    playbackRate: sanitizePlaybackRate(d.playbackRate),
    captionOffsets: sanitizeCaptionOffsets(d.captionOffsets),
    readingLarge: d.readingLarge === true,
  };
}

function sanitizeProfile(raw: unknown, fallbackId?: string): ListenerProfile | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const p = raw as Record<string, unknown>;
  const rawId =
    typeof p.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(p.id.trim())
      ? p.id.trim()
      : fallbackId;
  if (!rawId) return null;
  const now = Date.now();
  const createdAt =
    typeof p.createdAt === 'number' && Number.isFinite(p.createdAt) ? p.createdAt : now;
  const updatedAt =
    typeof p.updatedAt === 'number' && Number.isFinite(p.updatedAt) ? p.updatedAt : createdAt;
  return {
    id: rawId,
    name: sanitizeProfileName(p.name, 'Listener'),
    role: sanitizeProfileRole(p.role),
    color: sanitizeProfileColor(p.color),
    isGuestDefault: p.isGuestDefault === true ? true : undefined,
    createdAt,
    updatedAt,
    data: sanitizeProfileData(p.data),
  };
}

function generateProfileId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `p_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function migrateLegacySingleUserData(): ProfileData {
  if (typeof window === 'undefined') return createEmptyProfileData();
  const safeParse = (key: string): unknown => {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as unknown) : null;
    } catch {
      return null;
    }
  };
  const safeGet = (key: string): string | null => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  };

  return {
    progressByDate: sanitizeProgressMap(safeParse(LEGACY_PROGRESS_KEY)),
    listenHistoryByDate: sanitizeListenHistory(safeParse(LEGACY_HISTORY_KEY)),
    bookmarks: sanitizeBookmarks(safeParse(LEGACY_BOOKMARKS_KEY)),
    quizHistory: {},
    playbackRate: sanitizePlaybackRate(safeGet(LEGACY_RATE_KEY)),
    captionOffsets: sanitizeCaptionOffsets(safeParse(LEGACY_CAPTION_OFFSET_KEY)),
    readingLarge: safeGet(LEGACY_READING_LARGE_KEY) === 'true',
  };
}

function createDefaultGuestProfile(data?: ProfileData): ListenerProfile {
  const now = Date.now();
  return {
    id: 'guest',
    name: 'Guest',
    role: 'adult',
    color: 'gold',
    isGuestDefault: true,
    createdAt: now,
    updatedAt: now,
    data: data ?? createEmptyProfileData(),
  };
}

function readInitialStore(): ProfilesStoreState {
  if (typeof window === 'undefined') {
    const guest = createDefaultGuestProfile();
    return { activeProfileId: guest.id, profiles: [guest] };
  }
  try {
    const raw = window.localStorage.getItem(PROFILES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && Array.isArray((parsed as ProfilesStoreState).profiles)) {
        const listRaw = (parsed as { profiles: unknown[] }).profiles;
        const seen = new Set<string>();
        const profiles: ListenerProfile[] = [];
        for (const item of listRaw) {
          const clean = sanitizeProfile(item);
          if (clean && !seen.has(clean.id)) {
            seen.add(clean.id);
            profiles.push(clean);
          }
          if (profiles.length >= MAX_PROFILES) break;
        }
        if (profiles.length > 0) {
          const requestedId = (parsed as { activeProfileId?: unknown }).activeProfileId;
          const activeProfileId =
            typeof requestedId === 'string' && profiles.some((p) => p.id === requestedId)
              ? requestedId
              : profiles[0]!.id;
          return { activeProfileId, profiles };
        }
      }
    }
  } catch {
    // Fall back to legacy migration below
  }

  const migrated = migrateLegacySingleUserData();
  const guest = createDefaultGuestProfile(migrated);
  return { activeProfileId: guest.id, profiles: [guest] };
}

function writeStore(store: ProfilesStoreState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [store, setStore] = useState<ProfilesStoreState>(readInitialStore);
  const storeRef = useRef<ProfilesStoreState>(store);
  storeRef.current = store;

  const beforeSwitchCallbacksRef = useRef<Set<() => void>>(new Set());

  useEffect(() => {
    writeStore(store);
  }, [store]);

  const commitStore = useCallback((updater: (prev: ProfilesStoreState) => ProfilesStoreState) => {
    const next = updater(storeRef.current);
    storeRef.current = next;
    setStore(next);
    writeStore(next);
    return next;
  }, []);

  const runBeforeSwitchCallbacks = useCallback(() => {
    for (const cb of beforeSwitchCallbacksRef.current) {
      try {
        cb();
      } catch {
        // Never block profile switching on a listener error
      }
    }
  }, []);

  const registerBeforeSwitch = useCallback((callback: () => void) => {
    beforeSwitchCallbacksRef.current.add(callback);
    return () => {
      beforeSwitchCallbacksRef.current.delete(callback);
    };
  }, []);

  const activeProfile = useMemo<ListenerProfile>(() => {
    return (
      store.profiles.find((p) => p.id === store.activeProfileId) ??
      store.profiles[0] ??
      createDefaultGuestProfile()
    );
  }, [store]);

  const isDefaultGuestOnly = useMemo(() => {
    return store.profiles.length === 1 && Boolean(store.profiles[0]?.isGuestDefault);
  }, [store.profiles]);

  const selectProfile = useCallback(
    (id: string) => {
      if (storeRef.current.activeProfileId === id) return;
      if (!storeRef.current.profiles.some((p) => p.id === id)) return;
      runBeforeSwitchCallbacks();
      commitStore((prev) => ({
        ...prev,
        activeProfileId: prev.profiles.some((p) => p.id === id) ? id : prev.activeProfileId,
      }));
    },
    [commitStore, runBeforeSwitchCallbacks]
  );

  const createProfile = useCallback(
    (input: CreateProfileInput): ListenerProfile => {
      const cleanName = sanitizeProfileName(input.name, 'Listener');
      const cleanRole = sanitizeProfileRole(input.role);
      const cleanColor = sanitizeProfileColor(input.color);
      const now = Date.now();

      const prev = storeRef.current;
      const shouldPromoteGuest =
        Boolean(input.promoteGuestProgress) &&
        prev.profiles.length === 1 &&
        Boolean(prev.profiles[0]?.isGuestDefault);

      if (shouldPromoteGuest) {
        const guest = prev.profiles[0]!;
        const promoted: ListenerProfile = {
          ...guest,
          id: generateProfileId(),
          name: cleanName,
          role: cleanRole,
          color: cleanColor,
          isGuestDefault: undefined,
          updatedAt: now,
        };
        commitStore(() => ({
          activeProfileId: promoted.id,
          profiles: [promoted],
        }));
        return promoted;
      }

      if (prev.profiles.length >= MAX_PROFILES) {
        return activeProfile;
      }

      runBeforeSwitchCallbacks();
      const created: ListenerProfile = {
        id: generateProfileId(),
        name: cleanName,
        role: cleanRole,
        color: cleanColor,
        createdAt: now,
        updatedAt: now,
        data: createEmptyProfileData(),
      };
      commitStore((current) => ({
        activeProfileId: created.id,
        profiles: [...current.profiles, created],
      }));
      return created;
    },
    [activeProfile, commitStore, runBeforeSwitchCallbacks]
  );

  const updateProfileMeta = useCallback(
    (id: string, input: UpdateProfileMetaInput) => {
      commitStore((prev) => {
        const idx = prev.profiles.findIndex((p) => p.id === id);
        if (idx === -1) return prev;
        const target = prev.profiles[idx]!;
        const nextName =
          input.name !== undefined ? sanitizeProfileName(input.name, target.name) : target.name;
        const nextRole =
          input.role !== undefined ? sanitizeProfileRole(input.role) : target.role;
        const nextColor =
          input.color !== undefined ? sanitizeProfileColor(input.color) : target.color;
        const updated: ListenerProfile = {
          ...target,
          name: nextName,
          role: nextRole,
          color: nextColor,
          isGuestDefault: input.name !== undefined ? undefined : target.isGuestDefault,
          updatedAt: Date.now(),
        };
        const nextProfiles = prev.profiles.slice();
        nextProfiles[idx] = updated;
        return { ...prev, profiles: nextProfiles };
      });
    },
    [commitStore]
  );

  const deleteProfile = useCallback(
    (id: string) => {
      const prev = storeRef.current;
      if (prev.profiles.length <= 1) return;
      if (!prev.profiles.some((p) => p.id === id)) return;
      if (prev.activeProfileId === id) {
        runBeforeSwitchCallbacks();
      }
      commitStore((current) => {
        if (current.profiles.length <= 1) return current;
        const nextProfiles = current.profiles.filter((p) => p.id !== id);
        if (nextProfiles.length === 0) return current;
        const nextActiveId =
          current.activeProfileId === id ? nextProfiles[0]!.id : current.activeProfileId;
        return {
          activeProfileId: nextActiveId,
          profiles: nextProfiles,
        };
      });
    },
    [commitStore, runBeforeSwitchCallbacks]
  );

  const updateActiveData = useCallback(
    (updater: (data: ProfileData) => ProfileData) => {
      commitStore((prev) => {
        const idx = prev.profiles.findIndex((p) => p.id === prev.activeProfileId);
        if (idx === -1) return prev;
        const target = prev.profiles[idx]!;
        const nextData = updater(target.data);
        const nextProfiles = prev.profiles.slice();
        nextProfiles[idx] = {
          ...target,
          updatedAt: Date.now(),
          data: nextData,
        };
        return { ...prev, profiles: nextProfiles };
      });
    },
    [commitStore]
  );

  const setProgressByDate = useCallback(
    (next: Record<string, SavedSermonProgress>) => {
      updateActiveData((data) => ({
        ...data,
        progressByDate: sanitizeProgressMap(next),
      }));
    },
    [updateActiveData]
  );

  const setListenHistoryByDate = useCallback(
    (next: Record<string, SermonListenRecord>) => {
      updateActiveData((data) => ({
        ...data,
        listenHistoryByDate: sanitizeListenHistory(next),
      }));
    },
    [updateActiveData]
  );

  const setPlaybackRate = useCallback(
    (rate: SermonPlaybackRate) => {
      const clean = sanitizePlaybackRate(rate);
      updateActiveData((data) => ({
        ...data,
        playbackRate: clean,
      }));
    },
    [updateActiveData]
  );

  const setCaptionOffset = useCallback(
    (sermonDate: string, lang: SermonAudioLang, offsetSeconds: number) => {
      if (!isIsoDate(sermonDate)) return;
      const key = `${sermonDate}:${lang}`;
      const clamped = Math.max(-600, Math.min(600, Math.round(offsetSeconds * 10) / 10));
      updateActiveData((data) => {
        const nextOffsets = { ...data.captionOffsets };
        if (clamped === 0) {
          delete nextOffsets[key];
        } else {
          delete nextOffsets[key];
          nextOffsets[key] = clamped;
        }
        return {
          ...data,
          captionOffsets: sanitizeCaptionOffsets(nextOffsets),
        };
      });
    },
    [updateActiveData]
  );

  const toggleBookmark = useCallback(
    (item: RecentFridaySermonItem) => {
      if (!isIsoDate(item.sermonDate)) return;
      updateActiveData((data) => {
        const exists = data.bookmarks.some((b) => b.sermonDate === item.sermonDate);
        const nextBookmarks = exists
          ? data.bookmarks.filter((b) => b.sermonDate !== item.sermonDate)
          : [item, ...data.bookmarks];
        return {
          ...data,
          bookmarks: sanitizeBookmarks(nextBookmarks),
        };
      });
    },
    [updateActiveData]
  );

  const setReadingLarge = useCallback(
    (large: boolean) => {
      updateActiveData((data) => ({
        ...data,
        readingLarge: Boolean(large),
      }));
    },
    [updateActiveData]
  );

  const recordQuizCompletion = useCallback(
    (quizId: string, title: string, score: number, total: number) => {
      const cleanId = quizId.trim().slice(0, 120);
      if (!cleanId || total <= 0) return;
      const cleanScore = Math.max(0, Math.min(Math.floor(total), Math.floor(score)));
      const cleanTotal = Math.floor(total);
      const now = Date.now();
      updateActiveData((data) => {
        const prev = data.quizHistory[cleanId];
        const nextRecord: ProfileQuizRecord = {
          quizId: cleanId,
          title: title.slice(0, 180),
          bestScore: prev ? Math.max(prev.bestScore, cleanScore) : cleanScore,
          lastScore: cleanScore,
          total: cleanTotal,
          attempts: (prev?.attempts ?? 0) + 1,
          lastCompletedAt: now,
        };
        return {
          ...data,
          quizHistory: sanitizeQuizHistory({ ...data.quizHistory, [cleanId]: nextRecord }),
        };
      });
    },
    [updateActiveData]
  );

  const exportProfilesJson = useCallback((): string => {
    const payload: ExportPayload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      activeProfileId: storeRef.current.activeProfileId,
      profiles: storeRef.current.profiles,
    };
    return JSON.stringify(payload, null, 2);
  }, []);

  const importProfilesJson = useCallback(
    (raw: string): ImportProfilesResult => {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== 'object') {
          return { ok: false, error: 'That file does not look like a Friday Sermon backup.' };
        }
        const obj = parsed as { profiles?: unknown; activeProfileId?: unknown };
        if (!Array.isArray(obj.profiles) || obj.profiles.length === 0) {
          return { ok: false, error: 'No profiles were found in that backup file.' };
        }
        const imported: ListenerProfile[] = [];
        const seenIds = new Set<string>();
        for (const item of obj.profiles) {
          const clean = sanitizeProfile(item, generateProfileId());
          if (!clean) continue;
          const uniqueId = seenIds.has(clean.id) ? generateProfileId() : clean.id;
          seenIds.add(uniqueId);
          imported.push({ ...clean, id: uniqueId });
          if (imported.length >= MAX_PROFILES) break;
        }
        if (imported.length === 0) {
          return { ok: false, error: 'Could not read any valid profiles from that file.' };
        }
        runBeforeSwitchCallbacks();
        commitStore((prev) => {
          // If user only had the default untouched Guest profile, replace cleanly; otherwise merge by ID/name
          const onlyDefaultGuest =
            prev.profiles.length === 1 &&
            Boolean(prev.profiles[0]?.isGuestDefault) &&
            Object.keys(prev.profiles[0]!.data.progressByDate).length === 0 &&
            Object.keys(prev.profiles[0]!.data.listenHistoryByDate).length === 0 &&
            prev.profiles[0]!.data.bookmarks.length === 0;

          if (onlyDefaultGuest) {
            const nextActive =
              typeof obj.activeProfileId === 'string' &&
              imported.some((p) => p.id === obj.activeProfileId)
                ? obj.activeProfileId
                : imported[0]!.id;
            return { activeProfileId: nextActive, profiles: imported };
          }

          const byId = new Map<string, ListenerProfile>();
          for (const existing of prev.profiles) {
            byId.set(existing.id, existing);
          }
          for (const inc of imported) {
            byId.set(inc.id, inc);
          }
          const merged = Array.from(byId.values()).slice(0, MAX_PROFILES);
          const nextActive =
            typeof obj.activeProfileId === 'string' &&
            merged.some((p) => p.id === obj.activeProfileId)
              ? obj.activeProfileId
              : merged[0]!.id;
          return { activeProfileId: nextActive, profiles: merged };
        });
        return { ok: true, count: imported.length };
      } catch {
        return { ok: false, error: 'Could not parse that JSON backup file.' };
      }
    },
    [commitStore, runBeforeSwitchCallbacks]
  );

  const value = useMemo<ProfileContextValue>(
    () => ({
      profiles: store.profiles,
      activeProfile,
      isDefaultGuestOnly,
      selectProfile,
      createProfile,
      updateProfileMeta,
      deleteProfile,
      registerBeforeSwitch,
      setProgressByDate,
      setListenHistoryByDate,
      setPlaybackRate,
      setCaptionOffset,
      toggleBookmark,
      setReadingLarge,
      recordQuizCompletion,
      exportProfilesJson,
      importProfilesJson,
    }),
    [
      store.profiles,
      activeProfile,
      isDefaultGuestOnly,
      selectProfile,
      createProfile,
      updateProfileMeta,
      deleteProfile,
      registerBeforeSwitch,
      setProgressByDate,
      setListenHistoryByDate,
      setPlaybackRate,
      setCaptionOffset,
      toggleBookmark,
      setReadingLarge,
      recordQuizCompletion,
      exportProfilesJson,
      importProfilesJson,
    ]
  );

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfiles(): ProfileContextValue {
  const ctx = useContext(ProfileContext);
  if (!ctx) {
    throw new Error('useProfiles must be used within ProfileProvider');
  }
  return ctx;
}
