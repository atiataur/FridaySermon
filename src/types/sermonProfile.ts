// src/types/sermonProfile.ts — Shared types for audio playback state and listener profiles

import type { RecentFridaySermonItem } from '../services/fridaySermonService';

export type SermonAudioLang = 'en' | 'ur';
export const SERMON_PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const;
export type SermonPlaybackRate = (typeof SERMON_PLAYBACK_RATES)[number];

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

export type ProfileRole = 'adult' | 'child';

export const PROFILE_COLORS = ['gold', 'sage', 'navy', 'plum', 'teal'] as const;
export type ProfileColor = (typeof PROFILE_COLORS)[number];

export interface ProfileQuizRecord {
  quizId: string;
  title: string;
  bestScore: number;
  lastScore: number;
  total: number;
  attempts: number;
  lastCompletedAt: number;
}

export interface ProfileData {
  progressByDate: Record<string, SavedSermonProgress>;
  listenHistoryByDate: Record<string, SermonListenRecord>;
  bookmarks: RecentFridaySermonItem[];
  quizHistory: Record<string, ProfileQuizRecord>;
  playbackRate: SermonPlaybackRate;
  captionOffsets: Record<string, number>;
  readingLarge: boolean;
}

export interface ListenerProfile {
  id: string;
  name: string;
  role: ProfileRole;
  color: ProfileColor;
  isGuestDefault?: boolean;
  createdAt: number;
  updatedAt: number;
  data: ProfileData;
}
