export interface FridaySermonQuizQuestion {
  id: string;
  prompt: string;
  options: readonly string[];
  correctIndex: number;
  explanation: string;
  sermonCitation: string;
}

export interface FridaySermonQuizSet {
  id: string;
  title: string;
  subtitle: string;
  sermonDates: string;
  ageHint: string;
  sourceUrl: string;
  questions: readonly FridaySermonQuizQuestion[];
}

export interface RecentFridaySermonItem {
  sermonDate: string;
  displayDate: string;
  shortDate: string;
  title: string;
  sourceUrl: string;
}

export interface LiveFridaySermonData {
  sermonDate: string;
  displayDate: string;
  shortDate: string;
  title: string;
  synopsisHeading: string;
  deliveredBy: string;
  sourceUrl: string;
  shortUrl: string;
  mtaUrl?: string | null;
  youtubeUrl: string | null;
  audioEnUrl: string | null;
  audioUrUrl: string | null;
  paragraphs: readonly string[];
  highlights: readonly string[];
  talkTogetherPrompt: string;
  questions: readonly FridaySermonQuizQuestion[];
  generationMode: 'atfal-usa-form' | 'gemini-grounded' | 'synopsis-extracted';
  quizSource?: 'atfal-usa' | 'alislam-synopsis';
  quizSourceLabel?: string;
  quizSourceUrl?: string | null;
  quizFormUrl?: string | null;
  atfalQuizCheckedAt?: string | null;
  captionsAvailable?: boolean;
}

export interface SermonCaptionCue {
  start: number;
  end: number;
  text: string;
}

export interface PendingFridaySermonInfo {
  sermonDate: string;
  displayDate: string;
  shortDate: string;
}

export interface SermonCaptionsResponse {
  available: boolean;
  pending: boolean;
  sermonDate: string;
  source?: string;
  sourceUrl?: string | null;
  mtaDurationSeconds?: number | null;
  sermonStartSeconds?: number | null;
  sermonEndSeconds?: number | null;
  fatihaEndSeconds?: number | null;
  bodyStartSeconds?: number | null;
  closingKhutbahStartSeconds?: number | null;
  alIslamAudioDurationSeconds?: number | null;
  alIslamEnAudioDurationSeconds?: number | null;
  autoOffsetSeconds?: number | null;
  englishBodyDeltaSeconds?: number | null;
  checkedAt?: string;
  message?: string;
  cues: readonly SermonCaptionCue[];
}

export interface LiveFridaySermonMeta {
  lastCheckedAt: string;
  fetchedAt?: string;
  stale: boolean;
  refreshed?: boolean;
  isNewThisWeek: boolean;
  pendingFridaySermon?: PendingFridaySermonInfo | null;
  refreshIntervalHours: number;
  generationMode?: string;
}

export interface LiveFridaySermonResponse {
  available: boolean;
  sermon: LiveFridaySermonData | null;
  recentSermons: readonly RecentFridaySermonItem[];
  meta: LiveFridaySermonMeta;
}

export interface ArchiveYearResponse {
  available: boolean;
  year: number;
  availableYears: readonly number[];
  sermons: readonly RecentFridaySermonItem[];
}

export interface KidsSermonEpisode {
  pid: string;
  title: string;
  description: string;
  sermonDate: string | null;
  recordedYear: number | null;
  watchUrl: string;
  thumbnailUrl: string | null;
}

export interface KidsSermonEpisodesResponse {
  available: boolean;
  brandUrl: string;
  episodes: readonly KidsSermonEpisode[];
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/**
 * Computes the latest Friday whose sermon has concluded past 14:00 Europe/London (UK) time.
 * On Fridays before 2:00 PM UK, returns the previous week's Friday.
 */
export function getExpectedLatestFridayUK(nowMs = Date.now()): PendingFridaySermonInfo {
  const dt = new Date(nowMs);
  let year = dt.getUTCFullYear();
  let month = dt.getUTCMonth() + 1;
  let day = dt.getUTCDate();
  let dayIdx = dt.getUTCDay();
  let hour = dt.getUTCHours();

  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/London',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(dt);
    const get = (type: string) => parts.find((p) => p.type === type)?.value;
    const pYear = Number(get('year'));
    const pMonth = Number(get('month'));
    const pDay = Number(get('day'));
    const pWeekday = get('weekday');
    const pHour = Number(get('hour'));
    if (
      Number.isFinite(pYear) &&
      Number.isFinite(pMonth) &&
      Number.isFinite(pDay) &&
      pWeekday &&
      Object.prototype.hasOwnProperty.call(WEEKDAY_MAP, pWeekday) &&
      Number.isFinite(pHour)
    ) {
      year = pYear;
      month = pMonth;
      day = pDay;
      dayIdx = WEEKDAY_MAP[pWeekday]!;
      hour = pHour % 24;
    }
  } catch {
    // Fallback to UTC values above on older runtimes
  }

  const diffToFriday = dayIdx === 5 && hour < 14 ? 7 : (dayIdx + 2) % 7;
  const fridayUtc = new Date(Date.UTC(year, month - 1, day - diffToFriday));
  const sermonDate = fridayUtc.toISOString().slice(0, 10);
  const displayDate = fridayUtc.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const shortDate = fridayUtc.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
  return { sermonDate, displayDate, shortDate };
}

export const LIVE_SERMON_QUIZ_SET_ID = 'live-latest-friday-sermon';

let cachedResponse: LiveFridaySermonResponse | null = null;
let cachedAtMs = 0;
let inFlightPromise: Promise<LiveFridaySermonResponse | null> | null = null;
const byDateCache = new Map<string, LiveFridaySermonData>();
const archiveCache = new Map<number, ArchiveYearResponse>();
let kidsCache: { data: KidsSermonEpisodesResponse; cachedAtMs: number } | null = null;
const captionsCache = new Map<string, { data: SermonCaptionsResponse; cachedAtMs: number }>();
const captionsInFlight = new Map<string, Promise<SermonCaptionsResponse | null>>();
const CLIENT_CACHE_TTL_MS = 10 * 60 * 1000;
const CAPTIONS_PENDING_CLIENT_TTL_MS = 5 * 60 * 1000;
const KIDS_CACHE_TTL_MS = 30 * 60 * 1000;

export async function fetchLatestFridaySermon(): Promise<LiveFridaySermonResponse | null> {
  if (cachedResponse && Date.now() - cachedAtMs < CLIENT_CACHE_TTL_MS) {
    return cachedResponse;
  }
  if (inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    try {
      const res = await fetch('/api/friday-sermon/latest?v=4', {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as LiveFridaySermonResponse;
      if (!data || typeof data !== 'object') return null;
      cachedResponse = {
        ...data,
        recentSermons: Array.isArray(data.recentSermons) ? data.recentSermons : [],
      };
      cachedAtMs = Date.now();
      if (data.sermon?.sermonDate) {
        byDateCache.set(data.sermon.sermonDate, data.sermon);
      }
      return cachedResponse;
    } catch {
      return null;
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}

export async function fetchFridaySermonByDate(
  dateISO: string
): Promise<LiveFridaySermonData | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) return null;
  const cached = byDateCache.get(dateISO);
  if (cached) return cached;

  try {
    const res = await fetch(`/api/friday-sermon/by-date/${encodeURIComponent(dateISO)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { available?: boolean; sermon?: LiveFridaySermonData };
    if (data?.available && data.sermon) {
      byDateCache.set(dateISO, data.sermon);
      return data.sermon;
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchFridaySermonCaptions(
  dateISO: string
): Promise<SermonCaptionsResponse | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) return null;

  const cached = captionsCache.get(dateISO);
  if (cached) {
    if (cached.data.available) {
      return cached.data;
    }
    if (Date.now() - cached.cachedAtMs < CAPTIONS_PENDING_CLIENT_TTL_MS) {
      return cached.data;
    }
  }

  const inflight = captionsInFlight.get(dateISO);
  if (inflight) {
    return inflight;
  }

  const reqPromise = (async () => {
    try {
      const res = await fetch(`/api/friday-sermon/captions/${encodeURIComponent(dateISO)}?v=2`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as SermonCaptionsResponse;
      if (!data || typeof data !== 'object') return null;
      const normalized: SermonCaptionsResponse = {
        ...data,
        available: Boolean(data.available),
        pending: Boolean(data.pending),
        sermonDate: typeof data.sermonDate === 'string' ? data.sermonDate : dateISO,
        cues: Array.isArray(data.cues) ? data.cues : [],
      };
      captionsCache.set(dateISO, { data: normalized, cachedAtMs: Date.now() });
      return normalized;
    } catch {
      return null;
    } finally {
      captionsInFlight.delete(dateISO);
    }
  })();

  captionsInFlight.set(dateISO, reqPromise);
  return reqPromise;
}

export async function fetchFridaySermonArchive(year: number): Promise<ArchiveYearResponse | null> {
  const cached = archiveCache.get(year);
  if (cached) return cached;
  try {
    const res = await fetch(`/api/friday-sermon/archive/${encodeURIComponent(String(year))}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as ArchiveYearResponse;
    if (!data || typeof data !== 'object' || !Array.isArray(data.sermons)) return null;
    archiveCache.set(year, data);
    return data;
  } catch {
    return null;
  }
}

export async function fetchKidsSermonEpisodes(): Promise<KidsSermonEpisodesResponse | null> {
  if (kidsCache && Date.now() - kidsCache.cachedAtMs < KIDS_CACHE_TTL_MS) {
    return kidsCache.data;
  }
  try {
    const res = await fetch('/api/friday-sermon/kids', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as KidsSermonEpisodesResponse;
    if (!data || typeof data !== 'object' || !Array.isArray(data.episodes)) return null;
    kidsCache = { data, cachedAtMs: Date.now() };
    return data;
  } catch {
    return null;
  }
}

export function buildLiveSermonQuizSet(sermon: LiveFridaySermonData): FridaySermonQuizSet {
  return {
    id: LIVE_SERMON_QUIZ_SET_ID,
    title: `This Week’s Sermon — ${sermon.shortDate}`,
    subtitle: sermon.title,
    sermonDates: sermon.displayDate,
    ageHint: 'All Ages',
    sourceUrl: sermon.sourceUrl,
    questions: sermon.questions,
  };
}

export function formatRelativeSyncTime(iso?: string): string {
  if (!iso) return 'Updated daily';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return 'Updated daily';
  const diffMin = Math.max(0, Math.round((Date.now() - parsed) / 60000));
  if (diffMin < 2) return 'Synced just now';
  if (diffMin < 60) return `Synced ${diffMin}m ago`;
  const diffHrs = Math.round(diffMin / 60);
  if (diffHrs < 24) return `Synced ${diffHrs}h ago`;
  return 'Updated daily';
}
