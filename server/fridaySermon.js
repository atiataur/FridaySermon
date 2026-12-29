import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

export const ALISLAM_LATEST_SERMON_URL = 'https://www.alislam.org/friday-sermon/';
export const ATFAL_USA_QUIZ_URL = 'https://atfalusa.org/friday-sermon-quiz/';
const DAILY_REFRESH_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const FRIDAY_PULSE_TTL_MS = 60 * 60 * 1000; // 1 hour on Fri/Sat until new sermon lands
const ATFAL_QUIZ_RECHECK_TTL_MS = 3 * 60 * 60 * 1000; // 3 hours until matching Atfal USA quiz lands
const LATEST_SCHEMA_VERSION = 3;
const FETCH_TIMEOUT_MS = 10_000;
const DEFAULT_GEMINI_TEXT_MODEL = 'gemini-2.5-flash';
const RECENT_SERMONS_LIMIT = 12;
const ARCHIVE_MEMORY_LRU_LIMIT = 8;
const SERMON_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MTA_HOMEPAGE_URL = 'https://www.mta.tv/';
const MTA_SERMON_BRAND_URL = 'https://www.mta.tv/brand/2/friday-sermon';
const MTA_KIDS_BRAND_URL = 'https://www.mta.tv/brand/715/friday-sermon-4-kids';
const MTA_FETCH_TIMEOUT_MS = 8_000;
const MTA_INDEX_TTL_MS = 3 * 60 * 60 * 1000; // 3 hours
const ARCHIVE_YEAR_LRU_LIMIT = 10;
const ARCHIVE_CURRENT_YEAR_TTL_MS = 3 * 60 * 60 * 1000;
const ARCHIVE_PAST_YEAR_TTL_MS = 24 * 60 * 60 * 1000;
const KIDS_EPISODES_TTL_MS = 3 * 60 * 60 * 1000;
const MIN_ARCHIVE_YEAR = 2003;
const USER_AGENT = 'FridaySermon-MTA-Companion/1.0';
const CAPTIONS_PENDING_RECENT_TTL_MS = 3 * 60 * 60 * 1000; // 3h re-check for sermons < 10 days old
const CAPTIONS_PENDING_OLD_TTL_MS = 12 * 60 * 60 * 1000;
const CAPTIONS_READY_TTL_MS = 24 * 60 * 60 * 1000;
const RECENT_CAPTION_WINDOW_MS = 10 * 24 * 60 * 60 * 1000; // 10 days
const ARCHIVE_CAPTIONS_LRU_LIMIT = 8;
const MAX_CAPTION_CUES = 2000;

function decodeHtmlEntities(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&rsquo;|&#8217;/gi, '’')
    .replace(/&lsquo;|&#8216;/gi, '‘')
    .replace(/&rdquo;|&#8221;/gi, '”')
    .replace(/&ldquo;|&#8220;/gi, '“')
    .replace(/&ndash;|&#8211;/gi, '–')
    .replace(/&mdash;|&#8212;/gi, '—')
    .replace(/&hellip;|&#8230;/gi, '…')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function normalizeHonorifics(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/\(\s*aa\s*\)/gi, '(aba)')
    .replace(/\[\s*(sa|as|ra|rh|aba)\s*\]/gi, '($1)')
    .replace(/\s+\((sa|as|ra|rh|aba)\)/gi, ' ($1)')
    .replace(/([A-Za-z’'])\((sa|as|ra|rh|aba)\)/gi, '$1 ($2)')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function stripTagsToText(fragment) {
  if (typeof fragment !== 'string') return '';
  const withSupSpace = fragment
    .replace(/<sup[^>]*>\s*\(?(sa|as|ra|rh|aba|aa)\)?\s*<\/sup>/gi, ' ($1)')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?(?:em|strong|i|b|u|span|a|small|sup|sub)\b[^>]*>/gi, '')
    .replace(/<[^>]+>/g, ' ');
  return normalizeHonorifics(
    decodeHtmlEntities(withSupSpace)
      .replace(/\s+([,.;:!?’”)\]])/g, '$1')
      .replace(/([‘“(\[])\s+/g, '$1')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

function extractMetaContent(html, attrName, attrValue) {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tagRe = new RegExp(`<meta\\b[^>]*${attrName}=["']${escaped}["'][^>]*>`, 'i');
  const tagMatch = html.match(tagRe);
  if (!tagMatch) return '';
  const tag = tagMatch[0];
  const doubleQuoted = tag.match(/\bcontent="([^"]*)"/i);
  if (doubleQuoted?.[1]) return decodeHtmlEntities(doubleQuoted[1]).trim();
  const singleQuoted = tag.match(/\bcontent='([^']*)'/i);
  if (singleQuoted?.[1]) return decodeHtmlEntities(singleQuoted[1]).trim();
  return '';
}

function formatDisplayDate(isoDate) {
  if (!SERMON_DATE_RE.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatShortDate(isoDate) {
  if (!SERMON_DATE_RE.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

const WEEKDAY_MAP = {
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
export function getExpectedLatestFridayUK(nowMs = Date.now()) {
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
    const get = (type) => parts.find((p) => p.type === type)?.value;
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
      dayIdx = WEEKDAY_MAP[pWeekday];
      hour = pHour % 24;
    }
  } catch {
    // Fallback to UTC values above
  }

  const diffToFriday = dayIdx === 5 && hour < 14 ? 7 : (dayIdx + 2) % 7;
  const friday = new Date(Date.UTC(year, month - 1, day - diffToFriday));
  const sermonDate = friday.toISOString().slice(0, 10);
  return {
    sermonDate,
    displayDate: formatDisplayDate(sermonDate),
    shortDate: formatShortDate(sermonDate),
  };
}

/**
 * Parses an Al Islam yearly Friday Sermon archive page (`year-YYYY.html`)
 * into lightweight { sermonDate, displayDate, shortDate, title, sourceUrl } items.
 */
export function parseAlIslamYearArchiveHtml(html) {
  if (typeof html !== 'string' || html.length < 200) return [];
  const seen = new Set();
  const items = [];
  const linkRe = /<a\b[^>]+href=["']([^"']*(\d{4}-\d{2}-\d{2})\.html)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = linkRe.exec(html)) !== null) {
    const sermonDate = match[2];
    if (!sermonDate || seen.has(sermonDate)) continue;
    const title = stripTagsToText(match[3] || '');
    if (title.length < 4) continue;
    seen.add(sermonDate);
    items.push({
      sermonDate,
      displayDate: formatDisplayDate(sermonDate),
      shortDate: formatShortDate(sermonDate),
      title,
      sourceUrl: `https://www.alislam.org/friday-sermon/${sermonDate}.html`,
    });
  }
  return items.sort((a, b) => (a.sermonDate < b.sermonDate ? 1 : -1));
}

async function fetchRecentWeeklySermonList(latestSermon, fetchImpl) {
  const year = Number((latestSermon?.sermonDate || '').slice(0, 4)) || new Date().getUTCFullYear();
  const yearsToCheck = [year];
  const month = Number((latestSermon?.sermonDate || '').slice(5, 7)) || 12;
  if (month <= 3) {
    yearsToCheck.push(year - 1);
  }

  const collected = [];
  const seen = new Set();

  if (latestSermon?.sermonDate && latestSermon?.title) {
    seen.add(latestSermon.sermonDate);
    collected.push({
      sermonDate: latestSermon.sermonDate,
      displayDate: latestSermon.displayDate,
      shortDate: latestSermon.shortDate,
      title: latestSermon.title,
      sourceUrl: latestSermon.sourceUrl,
    });
  }

  for (const yr of yearsToCheck) {
    if (collected.length >= RECENT_SERMONS_LIMIT) break;
    try {
      const res = await fetchImpl(`https://www.alislam.org/friday-sermon/year-${yr}.html`, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml',
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) continue;
      const html = await res.text();
      const parsed = parseAlIslamYearArchiveHtml(html);
      for (const item of parsed) {
        if (seen.has(item.sermonDate)) continue;
        seen.add(item.sermonDate);
        collected.push(item);
        if (collected.length >= RECENT_SERMONS_LIMIT) break;
      }
    } catch {
      // Non-fatal: still return whatever we collected
    }
  }

  return collected
    .sort((a, b) => (a.sermonDate < b.sermonDate ? 1 : -1))
    .slice(0, RECENT_SERMONS_LIMIT);
}

/**
 * Parses the official Al Islam Friday Sermon HTML page (`https://www.alislam.org/friday-sermon/`)
 * into a clean structured synopsis object.
 */
export function parseAlIslamFridaySermonHtml(html) {
  if (typeof html !== 'string' || html.length < 500) {
    throw new Error('Al Islam Friday Sermon page response was empty or incomplete.');
  }

  const ogUrlRaw = extractMetaContent(html, 'property', 'og:url');
  const ogTitleRaw = extractMetaContent(html, 'property', 'og:title');
  const titleTagMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle = ogTitleRaw || (titleTagMatch?.[1] ? decodeHtmlEntities(titleTagMatch[1]).trim() : '');
  const title = normalizeHonorifics(rawTitle.replace(/\s*[-|–]\s*Al\s*Islam\s*$/i, '').trim());

  const dateMatch =
    ogUrlRaw.match(/(\d{4}-\d{2}-\d{2})/) ||
    html.match(/friday-sermon\/(\d{4}-\d{2}-\d{2})\.html/i) ||
    html.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  const sermonDate = dateMatch?.[1] || new Date().toISOString().slice(0, 10);

  const canonicalUrl = /^https?:\/\/www\.alislam\.org\/friday-sermon\/\d{4}-\d{2}-\d{2}\.html$/i.test(
    ogUrlRaw
  )
    ? ogUrlRaw.replace(/^http:\/\//i, 'https://')
    : `https://www.alislam.org/friday-sermon/${sermonDate}.html`;

  const khutbaMatch = html.match(/https?:\/\/khut\.ba\/[a-z0-9_-]+/i);
  const shortUrl = khutbaMatch?.[0] ? khutbaMatch[0].replace(/^http:\/\//i, 'https://') : canonicalUrl;

  const ytMatch = html.match(
    /(?:youtube\.com\/embed\/|img\.youtube\.com\/vi\/)([A-Za-z0-9_-]{11})/
  );
  const youtubeUrl = ytMatch?.[1] ? `https://www.youtube.com/watch?v=${ytMatch[1]}` : null;

  const allMp3s = [...new Set(html.match(/https?:\/\/files\.alislam\.cloud\/audio\/fs\/[^"'\s<>]+\.mp3/gi) || [])];
  const audioEnUrl =
    allMp3s.find((u) => /-EN\.mp3$/i.test(u)) ||
    null;
  const audioUrUrl =
    allMp3s.find((u) => /-UR\.mp3$/i.test(u)) ||
    null;

  // Extract official English Synopsis block from #summary-text up to the next tab-pane
  const summaryStart = html.indexOf('id="summary-text"');
  if (summaryStart === -1) {
    throw new Error('Could not locate #summary-text block on Al Islam Friday Sermon page.');
  }
  const summaryTagClose = html.indexOf('>', summaryStart);
  const nextTabPane = html.indexOf('class="tab-pane', summaryTagClose + 1);
  const summaryCommentEnd = html.indexOf('<!-- //Summary tab -->', summaryTagClose + 1);
  const summaryEndCandidates = [nextTabPane, summaryCommentEnd].filter((idx) => idx > summaryTagClose);
  const summaryEnd =
    summaryEndCandidates.length > 0
      ? Math.min(...summaryEndCandidates)
      : summaryTagClose + 18_000;
  const summaryHtml = html.slice(summaryTagClose + 1, summaryEnd);

  const headingMatch = summaryHtml.match(/<h[234][^>]*>([\s\S]*?)<\/h[234]>/i);
  const synopsisHeading = headingMatch?.[1]
    ? stripTagsToText(headingMatch[1]).replace(/^[‘'"]+|[’'"]+$/g, '').trim()
    : '';

  const rawParagraphs = [];
  const pRegex = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  let m;
  while ((m = pRegex.exec(summaryHtml)) !== null) {
    const inner = m[1] || '';
    if (/<h[1-6]\b/i.test(inner)) continue;
    const text = stripTagsToText(inner);
    if (text.length < 35) continue;
    if (/^NOTE:\s*Alislam Team/i.test(text)) continue;
    if (/English translation text not available/i.test(text)) continue;
    if (!rawParagraphs.includes(text)) {
      rawParagraphs.push(text);
    }
  }

  if (rawParagraphs.length === 0) {
    const fallbackText = stripTagsToText(summaryHtml);
    if (fallbackText.length >= 60) {
      rawParagraphs.push(fallbackText);
    }
  }

  if (!title || rawParagraphs.length === 0) {
    throw new Error('Parsed Friday Sermon had missing title or empty synopsis paragraphs.');
  }

  const contentHash = crypto
    .createHash('sha256')
    .update(`${sermonDate}|${title}|${rawParagraphs.join('\n')}`)
    .digest('hex')
    .slice(0, 16);

  return {
    sermonDate,
    displayDate: formatDisplayDate(sermonDate),
    shortDate: formatShortDate(sermonDate),
    title,
    synopsisHeading: synopsisHeading || title,
    deliveredBy: 'Hazrat Khalifatul Masih V (aba)',
    sourceUrl: canonicalUrl,
    shortUrl,
    youtubeUrl,
    audioEnUrl,
    audioUrUrl,
    paragraphs: rawParagraphs.slice(0, 16),
    contentHash,
  };
}

function trimToSentence(text, maxLen = 190) {
  if (!text) return '';
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  const slice = cleaned.slice(0, maxLen);
  const lastPeriod = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  if (lastPeriod > 70) {
    return slice.slice(0, lastPeriod + 1).trim();
  }
  return `${slice.replace(/\s+\S*$/, '').trim()}…`;
}

function buildKeyTakeawaysFromParagraphs(paragraphs) {
  const picks = [];
  const candidates = paragraphs.filter(
    (p) => !/he would continue narrating these incidents/i.test(p)
  );
  if (candidates.length === 0) return [];
  picks.push(trimToSentence(candidates[0], 210));
  if (candidates.length >= 3) {
    picks.push(trimToSentence(candidates[Math.floor(candidates.length / 3)], 200));
  }
  if (candidates.length >= 5) {
    picks.push(trimToSentence(candidates[Math.floor((candidates.length * 2) / 3)], 200));
  }
  if (candidates.length >= 2) {
    const last = trimToSentence(candidates[candidates.length - 1], 200);
    if (!picks.includes(last)) {
      picks.push(last);
    }
  }
  return picks.slice(0, 4);
}

/**
 * Deterministic grounded weekly quiz builder (zero external AI required).
 * Always produces 3 valid, family-friendly questions rooted strictly in this week's live Al Islam synopsis.
 */
export function buildFallbackWeeklyQuiz(parsed) {
  const citation = `Hazrat Khalifatul Masih V (aba), Friday Sermon, ${parsed.displayDate}`;
  const themeLabel = parsed.synopsisHeading || parsed.title;
  const highlights = buildKeyTakeawaysFromParagraphs(parsed.paragraphs);
  const introSnippet = trimToSentence(parsed.paragraphs[0] || themeLabel, 150);
  const lessonSnippet = trimToSentence(
    parsed.paragraphs[1] || parsed.paragraphs[0] || themeLabel,
    145
  );

  const q1Options = [
    themeLabel,
    'Rules for organising a sports competition',
    'How to build a school science project',
  ];

  const q2Options = [
    'Ignore the guidance until we are adults',
    lessonSnippet,
    'Only read the title and never reflect on it',
  ];

  const q3Options = [
    'Remembering the message only on Friday afternoon',
    'Arguing with friends about who listened longer',
    'Listening attentively, praying, and putting Huzoor (aba)’s guidance into practice at home',
  ];

  return {
    highlights,
    talkTogetherPrompt: `What is one small way our family can practise “${themeLabel}” this week?`,
    questions: [
      {
        id: `live-${parsed.sermonDate}-q1`,
        prompt: `What was the main subject of Huzoor (aba)’s Friday Sermon on ${parsed.displayDate}?`,
        options: q1Options,
        correctIndex: 0,
        explanation: introSnippet,
        sermonCitation: citation,
      },
      {
        id: `live-${parsed.sermonDate}-q2`,
        prompt: `Which key point did Hazrat Khalifatul Masih V (aba) highlight in this Friday Sermon?`,
        options: q2Options,
        correctIndex: 1,
        explanation: parsed.paragraphs[1] ? trimToSentence(parsed.paragraphs[1], 210) : introSnippet,
        sermonCitation: citation,
      },
      {
        id: `live-${parsed.sermonDate}-q3`,
        prompt: 'How should we respond after listening to this Friday Sermon?',
        options: q3Options,
        correctIndex: 2,
        explanation:
          'Listening to Huzoor (aba)’s weekly Friday Sermon helps adults, families, and children stay close to Khilafat and turn each week’s guidance into daily habits.',
        sermonCitation: citation,
      },
    ],
    generationMode: 'synopsis-extracted',
  };
}

function validateAiQuizPayload(raw, parsed) {
  if (!raw || typeof raw !== 'object') return null;
  const highlights = Array.isArray(raw.highlights)
    ? raw.highlights
        .filter((h) => typeof h === 'string' && h.trim().length >= 15)
        .map((h) => normalizeHonorifics(h.trim()).slice(0, 240))
        .slice(0, 4)
    : [];
  const talkTogetherPrompt =
    typeof raw.talkTogetherPrompt === 'string' && raw.talkTogetherPrompt.trim().length >= 15
      ? normalizeHonorifics(raw.talkTogetherPrompt.trim()).slice(0, 220)
      : `What is one way our family can practise “${parsed.synopsisHeading || parsed.title}” this week?`;

  const rawQuestions = Array.isArray(raw.questions) ? raw.questions : [];
  const citation = `Hazrat Khalifatul Masih V (aba), Friday Sermon, ${parsed.displayDate}`;
  const cleanQuestions = [];

  for (let i = 0; i < rawQuestions.length && cleanQuestions.length < 4; i += 1) {
    const q = rawQuestions[i];
    if (!q || typeof q !== 'object') continue;
    const prompt = typeof q.prompt === 'string' ? normalizeHonorifics(q.prompt.trim()) : '';
    const explanation =
      typeof q.explanation === 'string' ? normalizeHonorifics(q.explanation.trim()) : '';
    const options = Array.isArray(q.options)
      ? q.options
          .filter((o) => typeof o === 'string' && o.trim().length > 0)
          .map((o) => normalizeHonorifics(o.trim()).slice(0, 180))
      : [];
    const correctIndex = Number(q.correctIndex);
    if (
      prompt.length < 15 ||
      explanation.length < 15 ||
      options.length !== 3 ||
      !Number.isInteger(correctIndex) ||
      correctIndex < 0 ||
      correctIndex >= options.length
    ) {
      continue;
    }
    cleanQuestions.push({
      id: `live-${parsed.sermonDate}-q${cleanQuestions.length + 1}`,
      prompt: prompt.slice(0, 240),
      options,
      correctIndex,
      explanation: explanation.slice(0, 300),
      sermonCitation: citation,
    });
  }

  if (highlights.length < 2 || cleanQuestions.length < 3) {
    return null;
  }

  return {
    highlights,
    talkTogetherPrompt,
    questions: cleanQuestions,
    generationMode: 'gemini-grounded',
  };
}

async function generateGroundedQuizWithGemini(parsed, apiKey, fetchImpl) {
  if (!apiKey) return null;
  const synopsisBody = parsed.paragraphs.join('\n\n').slice(0, 9000);
  const promptText = [
    'You are helping Ahmadiyya Muslim families, adults, and children understand this week’s Friday Sermon by Hazrat Khalifatul Masih V (aba).',
    'Using ONLY the official Al Islam English synopsis below (do NOT invent facts, dates, or quotes not present in the text), produce JSON with:',
    '- "highlights": array of 3 or 4 concise, warm, clear bullet takeaways (1–2 short sentences each, easy for families to read together).',
    '- "talkTogetherPrompt": 1 warm family reflection question.',
    '- "questions": array of 4 multiple-choice comprehension questions grounded strictly in the synopsis. Each item MUST have:',
    '  - "prompt": clear question string',
    '  - "options": array of EXACTLY 3 concise answer choices (1 clearly accurate from the synopsis, 2 respectful plausible distractors — vary which index 0, 1, or 2 is correct)',
    '  - "correctIndex": integer 0, 1, or 2',
    '  - "explanation": 1–2 encouraging sentences explaining the answer from the sermon.',
    'Use standard Jama’at honorifics in parentheses: (sa), (as), (ra), (rh), (aba).',
    '',
    `Sermon Date: ${parsed.displayDate}`,
    `Title: ${parsed.title}`,
    `Synopsis Heading: ${parsed.synopsisHeading}`,
    '',
    'Official Al Islam Synopsis:',
    synopsisBody,
  ].join('\n');

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    DEFAULT_GEMINI_TEXT_MODEL
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: promptText }] }],
      generationConfig: {
        temperature: 0.25,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) return null;
  const data = await res.json();
  const textPart = data?.candidates?.[0]?.content?.parts?.find((p) => typeof p?.text === 'string')?.text;
  if (!textPart) return null;

  try {
    const parsedJson = JSON.parse(textPart);
    return validateAiQuizPayload(parsedJson, parsed);
  } catch {
    return null;
  }
}

const ATFAL_MONTH_MAP = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const ATFAL_META_PROMPT_RE =
  /\b(your name|full name|first name|last name|email|majlis|jama['’‘]?at|region|chapter|zone|halqa|age\s*group|your age|which age|sitara|hilal|qamar|badr|aims\s*id|member\s*id|phone|city|state|country|gender|how did you (?:listen|watch)|where did you (?:listen|watch)|did you listen|feedback|comments|suggestions)\b/i;

const ATFAL_AGE_GROUP_CHOICE_RE = /\b(sitara|hilal|qamar|badr)\b/i;
const ATFAL_LISTEN_CHOICE_RE =
  /\b(listened to the full sermon|friday sermon for kids|read the summary|this week with huzur)\b/i;

const QUIZ_STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'into', 'onto', 'about', 'after', 'before',
  'when', 'what', 'where', 'which', 'who', 'whom', 'whose', 'how', 'why', 'did', 'does', 'was',
  'were', 'are', 'had', 'has', 'have', 'his', 'her', 'hers', 'him', 'their', 'them', 'they', 'our',
  'your', 'you', 'one', 'ones', 'would', 'could', 'should', 'will', 'shall', 'can', 'may', 'might',
  'must', 'then', 'than', 'there', 'here', 'been', 'being', 'also', 'only', 'very', 'more', 'most',
  'such', 'some', 'other', 'others', 'person', 'people', 'someone', 'anyone', 'something',
  'anything', 'said', 'say', 'says', 'told', 'tell', 'asked', 'ask', 'huzoor', 'huzur', 'holiness',
  'hazrat', 'friday', 'sermon', 'islam', 'allah', 'god', 'she', 'but', 'out', 'all', 'any', 'its',
  'way', 'man', 'because', 'usually', 'handle', 'respond', 'needed', 'during', 'while', 'through',
  'between', 'under', 'over', 'above', 'below', 'each', 'every', 'much', 'many', 'just', 'even',
  'still', 'back', 'upon', 'thus', 'rather', 'instead',
]);

function stemQuizToken(word) {
  const w = String(word || '').toLowerCase();
  const suffixes = [
    'ingly', 'edly', 'tion', 'sion', 'ment', 'ness', 'fully', 'less', 'able', 'ible',
    'ing', 'ied', 'ies', 'ers', 'est', 'ed', 'ly', 'es', 's',
  ];
  for (const suf of suffixes) {
    if (w.length > suf.length + 2 && w.endsWith(suf)) {
      if (suf === 'ied' || suf === 'ies') {
        return `${w.slice(0, -3)}y`;
      }
      return w.slice(0, -suf.length);
    }
  }
  return w;
}

function tokenizeQuizText(text, keepStops = false) {
  if (typeof text !== 'string' || !text) return [];
  const normalized = text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\((?:sa|as|ra|rh|aba|aa)\)/g, ' ')
    .replace(/'s\b/g, '');
  const raw = normalized.match(/[a-z0-9]+/g) || [];
  const out = [];
  for (const token of raw) {
    if (token.length < 2) continue;
    if (!keepStops && QUIZ_STOPWORDS.has(token)) continue;
    out.push(stemQuizToken(token));
  }
  return out;
}

function buildQuizBigrams(tokens) {
  const set = new Set();
  for (let i = 0; i < tokens.length - 1; i += 1) {
    set.add(`${tokens[i]}_${tokens[i + 1]}`);
  }
  return set;
}

function splitSynopsisSentences(paragraphs) {
  const sentences = [];
  for (let pi = 0; pi < paragraphs.length; pi += 1) {
    const p = typeof paragraphs[pi] === 'string' ? paragraphs[pi].trim() : '';
    if (!p) continue;
    const parts = p.split(/(?<=[.!?])\s+(?=[A-Z“‘"'(])/);
    for (const s of parts) {
      const cleaned = s.trim();
      if (cleaned.length > 18) {
        sentences.push({ pi, text: cleaned });
      }
    }
  }
  return sentences;
}

function parseAtfalFormDateISO(title, description) {
  const combined = `${title || ''}\n${description || ''}`;

  const isoMatch = combined.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch?.[1]) return isoMatch[1];

  const monthNames = Object.keys(ATFAL_MONTH_MAP).join('|');
  const usRe = new RegExp(
    `\\b(${monthNames})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d{2})\\b`,
    'i'
  );
  const usMatch = combined.match(usRe);
  if (usMatch) {
    const mm = ATFAL_MONTH_MAP[usMatch[1].toLowerCase()];
    const dd = Number(usMatch[2]);
    const yyyy = Number(usMatch[3]);
    if (mm && dd >= 1 && dd <= 31 && yyyy >= 2020 && yyyy <= 2040) {
      return `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
  }

  const ukRe = new RegExp(
    `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthNames})\\.?,?\\s+(20\\d{2})\\b`,
    'i'
  );
  const ukMatch = combined.match(ukRe);
  if (ukMatch) {
    const dd = Number(ukMatch[1]);
    const mm = ATFAL_MONTH_MAP[ukMatch[2].toLowerCase()];
    const yyyy = Number(ukMatch[3]);
    if (mm && dd >= 1 && dd <= 31 && yyyy >= 2020 && yyyy <= 2040) {
      return `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
  }

  return null;
}

function diffDaysBetweenISO(aISO, bISO) {
  if (!SERMON_DATE_RE.test(aISO || '') || !SERMON_DATE_RE.test(bISO || '')) return Number.POSITIVE_INFINITY;
  const [ay, am, ad] = aISO.split('-').map(Number);
  const [by, bm, bd] = bISO.split('-').map(Number);
  const msA = Date.UTC(ay, am - 1, ad);
  const msB = Date.UTC(by, bm - 1, bd);
  return Math.round(Math.abs(msA - msB) / 86_400_000);
}

/**
 * Pure parser for Atfal USA's weekly Friday Sermon Google Form (`FB_PUBLIC_LOAD_DATA_`).
 * Keeps only multiple-choice comprehension questions (type 2), stripping Name, Majlis,
 * Age Group, and listening-method survey fields.
 */
export function parseAtfalGoogleFormHtml(html) {
  if (typeof html !== 'string' || html.length < 100) return null;
  const match = html.match(/var\s+FB_PUBLIC_LOAD_DATA_\s*=\s*(\[[\s\S]*?\]);\s*<\/script>/);
  if (!match?.[1]) return null;

  let data;
  try {
    data = JSON.parse(match[1]);
  } catch {
    return null;
  }

  const formBody = Array.isArray(data) && Array.isArray(data[1]) ? data[1] : null;
  if (!formBody) return null;

  const formDescription = typeof formBody[0] === 'string' ? formBody[0].trim() : '';
  const formTitle = typeof formBody[8] === 'string' ? formBody[8].trim() : '';
  const items = Array.isArray(formBody[1]) ? formBody[1] : [];
  const formDateISO = parseAtfalFormDateISO(formTitle, formDescription);
  const rawQuestions = [];

  for (const item of items) {
    if (!Array.isArray(item) || item.length < 5) continue;
    const itemType = item[3];
    if (itemType !== 2) continue; // Only radio multiple-choice questions

    const prompt = normalizeHonorifics(stripTagsToText(String(item[1] || '')));
    if (prompt.length < 8) continue;
    if (ATFAL_META_PROMPT_RE.test(prompt)) continue;

    const entry = Array.isArray(item[4]) && Array.isArray(item[4][0]) ? item[4][0] : null;
    const rawChoices = entry && Array.isArray(entry[1]) ? entry[1] : null;
    if (!rawChoices || rawChoices.length < 2) continue;

    const hasOtherOption = rawChoices.some((c) => Array.isArray(c) && c.length > 4 && c[4] === 1);
    if (hasOtherOption) continue;

    const options = [];
    for (const choice of rawChoices) {
      if (!Array.isArray(choice) || typeof choice[0] !== 'string') continue;
      const cleaned = normalizeHonorifics(choice[0].trim());
      if (cleaned) options.push(cleaned);
    }

    if (options.length < 2 || options.length > 4) continue;

    const combinedChoices = options.join(' ');
    if (ATFAL_AGE_GROUP_CHOICE_RE.test(combinedChoices) && options.every((o) => /\(\d/.test(o))) {
      continue;
    }
    if (ATFAL_LISTEN_CHOICE_RE.test(combinedChoices)) {
      continue;
    }

    rawQuestions.push({ prompt: prompt.slice(0, 400), options });
  }

  return {
    formTitle,
    formDescription,
    formDateISO,
    rawQuestions,
  };
}

/**
 * Deterministic grounder pairing Atfal USA's pulled multiple-choice questions with the
 * official Al Islam English synopsis to determine correctIndex and a warm explanation.
 */
export function groundAtfalQuestionsWithSynopsis(rawQuestions, parsed) {
  const paragraphs = Array.isArray(parsed?.paragraphs) ? parsed.paragraphs : [];
  const synopsisHeading = typeof parsed?.synopsisHeading === 'string' ? parsed.synopsisHeading : '';
  const sermonTitle = typeof parsed?.title === 'string' ? parsed.title : '';
  const citation = `Hazrat Khalifatul Masih V (aba), Friday Sermon, ${parsed.displayDate}`;

  const headingToks = new Set(tokenizeQuizText(synopsisHeading));
  const titleToks = new Set(tokenizeQuizText(sermonTitle));
  const headingBigrams = buildQuizBigrams(tokenizeQuizText(synopsisHeading, true));
  const titleBigrams = buildQuizBigrams(tokenizeQuizText(sermonTitle, true));
  const p0Toks = new Set(tokenizeQuizText(paragraphs[0] || ''));

  const paraTokSets = paragraphs.map((p) => new Set(tokenizeQuizText(p)));
  const fullText = paragraphs.join(' ');
  const fullToks = new Set(tokenizeQuizText(fullText));
  const fullBigrams = buildQuizBigrams(tokenizeQuizText(fullText, true));
  const allSentences = splitSynopsisSentences(paragraphs);

  return rawQuestions.slice(0, 12).map((q, qi) => {
    const prompt = q.prompt;
    const options = q.options;
    const pLower = prompt.toLowerCase();
    const isTopicQ =
      /\b(topic|subject|title|theme|about)\b.*\b(sermon|khutbah)\b|\b(sermon|khutbah)\b.*\b(topic|subject|title|theme|about)\b/i.test(
        pLower
      );

    const pToks = new Set(tokenizeQuizText(prompt));
    const optTokSets = options.map((o) => new Set(tokenizeQuizText(o)));
    const optBigrams = options.map((o) => buildQuizBigrams(tokenizeQuizText(o, true)));

    const df = new Map();
    for (const s of optTokSets) {
      for (const t of s) {
        df.set(t, (df.get(t) || 0) + 1);
      }
    }
    const bdf = new Map();
    for (const bs of optBigrams) {
      for (const b of bs) {
        bdf.set(b, (bdf.get(b) || 0) + 1);
      }
    }

    const uWeight = (t) => 1 / Math.pow(df.get(t) || 1, 1.5);
    const bWeight = (b) => 1 / Math.pow(bdf.get(b) || 1, 1.5);

    // Localize top matching paragraphs by IDF-weighted prompt token overlap
    const paraScores = paragraphs.map((para, pi) => {
      const pt = paraTokSets[pi];
      let score = 0;
      for (const t of pToks) {
        if (pt.has(t)) {
          let docCount = 0;
          for (const set of paraTokSets) {
            if (set.has(t)) docCount += 1;
          }
          score += 1 / (1 + docCount);
        }
      }
      return { score, pi, para };
    });
    paraScores.sort((a, b) => b.score - a.score);
    const topParaIdxs = new Set(
      paraScores.slice(0, 2).filter((p) => p.score > 0).map((p) => p.pi)
    );
    const localText = [...topParaIdxs]
      .sort((a, b) => a - b)
      .map((pi) => paragraphs[pi])
      .join(' ');
    const localToks = new Set(tokenizeQuizText(localText));
    const localBigrams = buildQuizBigrams(tokenizeQuizText(localText, true));

    let bestIndex = 0;
    let bestScore = Number.NEGATIVE_INFINITY;

    for (let oi = 0; oi < options.length; oi += 1) {
      const ot = optTokSets[oi];
      const ob = optBigrams[oi];
      let sc = 0;

      if (isTopicQ) {
        for (const t of ot) {
          if (headingToks.has(t)) sc += uWeight(t) * 3.0;
          if (titleToks.has(t)) sc += uWeight(t) * 1.5;
          if (!headingToks.has(t) && !titleToks.has(t) && !p0Toks.has(t)) {
            sc -= uWeight(t) * 1.2;
          }
        }
        for (const b of ob) {
          if (headingBigrams.has(b)) sc += bWeight(b) * 4.0;
          if (titleBigrams.has(b)) sc += bWeight(b) * 2.0;
        }
      } else {
        for (const t of ot) {
          if (localToks.has(t)) sc += uWeight(t) * 2.5;
          if (fullToks.has(t)) sc += uWeight(t) * 0.5;
          if (!localToks.has(t) && !fullToks.has(t)) sc -= uWeight(t) * 0.6;
        }
        for (const b of ob) {
          if (localBigrams.has(b)) sc += bWeight(b) * 3.5;
          if (fullBigrams.has(b)) sc += bWeight(b) * 0.8;
        }
      }

      if (sc > bestScore) {
        bestScore = sc;
        bestIndex = oi;
      }
    }

    let explanation = '';
    if (isTopicQ) {
      const p0Sents = splitSynopsisSentences(paragraphs.slice(0, 1));
      const matchedTopicSent = p0Sents.find((s) => {
        const sToks = new Set(tokenizeQuizText(s.text));
        let hits = 0;
        for (const t of optTokSets[bestIndex]) {
          if (sToks.has(t)) hits += 1;
        }
        return hits >= 2;
      });
      const candidate =
        matchedTopicSent?.text ||
        `In this Friday Sermon, Huzoor (aba) spoke on “${synopsisHeading || sermonTitle}”.`;
      explanation =
        candidate.length <= 280
          ? candidate
          : `In this Friday Sermon, Huzoor (aba) spoke on “${synopsisHeading || sermonTitle}”.`;
    } else {
      const winToks = new Set([...pToks, ...optTokSets[bestIndex]]);
      const candidateSentences = allSentences.filter((s) =>
        topParaIdxs.size > 0 ? topParaIdxs.has(s.pi) : true
      );
      let bestSent = '';
      let bestSentScore = -1;
      for (const s of candidateSentences) {
        const sToks = new Set(tokenizeQuizText(s.text));
        let sc = 0;
        for (const t of winToks) {
          if (sToks.has(t)) sc += optTokSets[bestIndex].has(t) ? 2 : 1;
        }
        if (sc > bestSentScore) {
          bestSentScore = sc;
          bestSent = s.text;
        }
      }
      explanation = trimToSentence(
        bestSent || paragraphs[paraScores[0]?.pi || 0] || `Reflect on Huzoor (aba)’s guidance from ${parsed.displayDate}.`,
        240
      );
    }

    return {
      id: `atfal-${parsed.sermonDate}-q${qi + 1}`,
      prompt,
      options,
      correctIndex: bestIndex,
      explanation,
      sermonCitation: citation,
    };
  });
}

async function groundAtfalQuestionsWithGemini(rawQuestions, parsed, apiKey, fetchImpl) {
  if (!apiKey || !Array.isArray(rawQuestions) || rawQuestions.length === 0) return null;
  const synopsisBody = parsed.paragraphs.join('\n\n').slice(0, 9000);
  const questionsInput = rawQuestions.map((q, idx) => ({
    index: idx,
    prompt: q.prompt,
    options: q.options,
  }));
  const promptText = [
    'Using ONLY the official Al Islam Friday Sermon synopsis below, identify the exact correct answer index and write a warm, concise 1–2 sentence explanation for each quiz question from Atfal USA.',
    'Do NOT alter the question prompts or answer options.',
    'Return JSON: { "answers": [ { "index": 0, "correctIndex": 0, "explanation": "..." } ] }',
    'Use standard Jama’at honorifics in parentheses: (sa), (as), (ra), (rh), (aba).',
    '',
    `Sermon Date: ${parsed.displayDate}`,
    `Title: ${parsed.title}`,
    `Synopsis Heading: ${parsed.synopsisHeading}`,
    '',
    'Official Al Islam Synopsis:',
    synopsisBody,
    '',
    'Questions JSON:',
    JSON.stringify(questionsInput),
  ].join('\n');

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    DEFAULT_GEMINI_TEXT_MODEL
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: promptText }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  const textPart = data?.candidates?.[0]?.content?.parts?.find((p) => typeof p?.text === 'string')?.text;
  if (!textPart) return null;

  try {
    const parsedJson = JSON.parse(textPart);
    const answers = Array.isArray(parsedJson?.answers) ? parsedJson.answers : null;
    if (!answers || answers.length < rawQuestions.length) return null;
    const citation = `Hazrat Khalifatul Masih V (aba), Friday Sermon, ${parsed.displayDate}`;
    const answerByIdx = new Map();
    for (const a of answers) {
      if (a && typeof a === 'object' && Number.isInteger(Number(a.index))) {
        answerByIdx.set(Number(a.index), a);
      }
    }
    const out = [];
    for (let i = 0; i < rawQuestions.length; i += 1) {
      const q = rawQuestions[i];
      const a = answerByIdx.get(i);
      const correctIndex = Number(a?.correctIndex);
      const explanation =
        typeof a?.explanation === 'string' ? normalizeHonorifics(a.explanation.trim()) : '';
      if (
        !Number.isInteger(correctIndex) ||
        correctIndex < 0 ||
        correctIndex >= q.options.length ||
        explanation.length < 12
      ) {
        return null;
      }
      out.push({
        id: `atfal-${parsed.sermonDate}-q${i + 1}`,
        prompt: q.prompt,
        options: q.options,
        correctIndex,
        explanation: explanation.slice(0, 320),
        sermonCitation: citation,
      });
    }
    return out;
  } catch {
    return null;
  }
}

async function fetchAndGroundAtfalUsaQuiz(parsed, apiKey, fetchImpl) {
  try {
    const res = await fetchImpl(ATFAL_USA_QUIZ_URL, {
      redirect: 'follow',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return { matched: false };
    const html = await res.text();
    const form = parseAtfalGoogleFormHtml(html);
    if (!form || !Array.isArray(form.rawQuestions) || form.rawQuestions.length < 2) {
      return { matched: false };
    }

    if (form.formDateISO) {
      if (diffDaysBetweenISO(form.formDateISO, parsed.sermonDate) > 2) {
        return { matched: false, formDateISO: form.formDateISO };
      }
    } else {
      // Fallback when no date appears in the form title/description: require meaningful synopsis overlap
      const synopsisToks = new Set(
        tokenizeQuizText(`${parsed.title} ${parsed.synopsisHeading} ${(parsed.paragraphs || []).join(' ')}`)
      );
      let matchedTerms = 0;
      for (const q of form.rawQuestions) {
        for (const t of tokenizeQuizText(`${q.prompt} ${q.options.join(' ')}`)) {
          if (synopsisToks.has(t)) matchedTerms += 1;
        }
      }
      if (matchedTerms < 6) {
        return { matched: false };
      }
    }

    let questions = null;
    if (apiKey) {
      try {
        questions = await groundAtfalQuestionsWithGemini(form.rawQuestions, parsed, apiKey, fetchImpl);
      } catch {
        questions = null;
      }
    }
    if (!questions) {
      questions = groundAtfalQuestionsWithSynopsis(form.rawQuestions, parsed);
    }

    return {
      matched: true,
      questions,
      formUrl: res.url || ATFAL_USA_QUIZ_URL,
      formDateISO: form.formDateISO,
    };
  } catch {
    return { matched: false };
  }
}

function createStandaloneCacheStore({ dataDir, injectedStore }) {
  if (injectedStore) return injectedStore;
  const canWriteDisk = Boolean(dataDir) && !process.env.VERCEL;
  const filePath = canWriteDisk ? path.join(dataDir, 'friday-sermon-latest.json') : null;
  return {
    backend: filePath ? 'local-json' : 'memory',
    async getObject(_key) {
      if (!filePath) return null;
      try {
        if (!fs.existsSync(filePath)) return null;
        return { body: fs.readFileSync(filePath, 'utf8') };
      } catch {
        return null;
      }
    },
    async putObject(_key, body) {
      if (!filePath) return;
      try {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, body, 'utf8');
      } catch {
        // Read-only or restricted filesystem; keep in-memory cache
      }
    },
  };
}

function isCacheFresh(record, nowMs) {
  if (!record || !record.lastCheckedAt || !record.sermon) return false;
  if (Number(record.schemaVersion || 0) < LATEST_SCHEMA_VERSION) return false;
  if (!Array.isArray(record.recentSermons) || record.recentSermons.length < 2) return false;
  const checkedMs = Date.parse(record.lastCheckedAt);
  if (!Number.isFinite(checkedMs)) return false;
  const ageMs = nowMs - checkedMs;
  if (ageMs < 0) return true;

  const expected = getExpectedLatestFridayUK(nowMs);
  const waitingForThisFridaysSermon = record.sermon.sermonDate < expected.sermonDate;

  const ttlMs = waitingForThisFridaysSermon ? FRIDAY_PULSE_TTL_MS : DAILY_REFRESH_TTL_MS;
  if (ageMs >= ttlMs) return false;

  if (record.sermon.generationMode !== 'atfal-usa-form') {
    const atfalCheckedMs = Date.parse(record.sermon.atfalQuizCheckedAt || record.lastCheckedAt);
    if (!Number.isFinite(atfalCheckedMs) || nowMs - atfalCheckedMs >= ATFAL_QUIZ_RECHECK_TTL_MS) {
      return false;
    }
  }

  return true;
}

function computeIsNewThisWeek(sermonDate, nowMs) {
  if (!SERMON_DATE_RE.test(sermonDate || '')) return false;
  const expected = getExpectedLatestFridayUK(nowMs);
  return sermonDate >= expected.sermonDate;
}

export function isAllowedMtaAssetUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    return /^(?:(?:www\.)?mta\.tv|mta-vod\.akamaized\.net|cdn\.mta\.tv)$/i.test(parsed.hostname);
  } catch {
    return false;
  }
}

function extractNextDataJson(html) {
  if (typeof html !== 'string' || html.length < 50) return null;
  const match = html.match(/<script\s+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match?.[1]) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

/**
 * Extracts recent Friday Sermon episode metadata from MTA.tv homepage __NEXT_DATA__.
 * Excludes non-sermon documentaries such as "friday-sermon-reflections".
 */
export function parseMtaHomepageSermons(html) {
  const nextData = extractNextDataJson(html);
  if (!nextData) return [];
  const byDate = new Map();

  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (
      typeof node.permalink === 'string' &&
      /^\/programme\/\d+\/friday-sermon(?:-|$)/i.test(node.permalink) &&
      !/reflections/i.test(node.permalink) &&
      !/4-kids|fs4kids/i.test(node.permalink)
    ) {
      const inferredDate =
        typeof node.recordDate === 'string' && SERMON_DATE_RE.test(node.recordDate)
          ? node.recordDate
          : parseAtfalFormDateISO(
              typeof node.title_eng === 'string' ? node.title_eng : '',
              typeof node.description_eng === 'string' ? node.description_eng : ''
            );
      if (inferredDate && SERMON_DATE_RE.test(inferredDate)) {
        const existing = byDate.get(inferredDate);
        const durationSeconds =
          typeof node.durationSeconds === 'number' && Number.isFinite(node.durationSeconds)
            ? node.durationSeconds
            : existing?.durationSeconds ?? null;
        byDate.set(inferredDate, {
          recordDate: inferredDate,
          pid: String(node.pid || node.objectID || existing?.pid || ''),
          permalink: node.permalink,
          durationSeconds,
        });
      }
    }
    for (const val of Object.values(node)) {
      walk(val);
    }
  };

  walk(nextData);
  return [...byDate.values()].sort((a, b) => (a.recordDate < b.recordDate ? 1 : -1));
}

export function isAllowedMtaImageUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && parsed.hostname.toLowerCase() === 'images.mta.tv';
  } catch {
    return false;
  }
}

export function parseMtaKidsEpisodes(html) {
  const nextData = extractNextDataJson(html);
  const similar = nextData?.props?.pageProps?.similar;
  if (!Array.isArray(similar)) return [];
  const episodes = [];
  const seen = new Set();
  for (const item of similar) {
    if (!item || typeof item !== 'object') continue;
    const pid = String(item.pid || item.objectID || '').trim();
    const permalink = typeof item.permalink === 'string' ? item.permalink.trim() : '';
    const rawTitle = typeof item.title_eng === 'string' ? item.title_eng.trim() : '';
    if (!pid || seen.has(pid) || !permalink.startsWith('/programme/') || !rawTitle) continue;
    seen.add(pid);

    const watchUrl = `https://www.mta.tv${permalink}`;
    if (!isAllowedMtaAssetUrl(watchUrl)) continue;

    const rawDesc = typeof item.description_eng === 'string' ? item.description_eng.trim() : '';
    const description = normalizeHonorifics(rawDesc.replace(/\s+/g, ' ').slice(0, 320));
    const title = normalizeHonorifics(rawTitle.replace(/\s+/g, ' '));
    const sermonDate = parseAtfalFormDateISO('', rawDesc);
    const thumbPath =
      typeof item.teaserImage?.['16x9'] === 'string' ? item.teaserImage['16x9'].trim() : '';
    const candidateThumb = thumbPath.startsWith('/')
      ? `https://images.mta.tv${thumbPath}?imwidth=770`
      : '';
    const thumbnailUrl = isAllowedMtaImageUrl(candidateThumb) ? candidateThumb : null;
    const recordedYear = Number.isInteger(Number(item.recordedYear))
      ? Number(item.recordedYear)
      : null;

    episodes.push({
      pid,
      title,
      description,
      sermonDate: sermonDate && SERMON_DATE_RE.test(sermonDate) ? sermonDate : null,
      recordedYear,
      watchUrl,
      thumbnailUrl,
    });
    if (episodes.length >= 12) break;
  }
  return episodes;
}

/**
 * Extracts the official English WebVTT subtitle track URL and exact duration from an
 * MTA.tv programme page __NEXT_DATA__ payload.
 */
export function parseMtaProgrammeCaptionsMeta(html, permalink = '') {
  const nextData = extractNextDataJson(html);
  if (!nextData) return null;

  const candidates = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (Array.isArray(node.textTracks) && node.textTracks.length > 0) {
      candidates.push(node);
    }
    for (const val of Object.values(node)) {
      walk(val);
    }
  };

  walk(nextData);
  if (candidates.length === 0) return null;

  const target =
    (permalink
      ? candidates.find((c) => typeof c.permalink === 'string' && c.permalink === permalink)
      : null) || candidates[0];

  const engTrack = target.textTracks.find((t) => {
    if (!t || typeof t !== 'object') return false;
    const code = String(t.languageCode || '').toLowerCase();
    return (code === 'eng' || code === 'en') && isAllowedMtaAssetUrl(t.url);
  });

  if (!engTrack) return null;

  const mtaDurationSeconds =
    typeof target.durationSeconds === 'number' && Number.isFinite(target.durationSeconds)
      ? target.durationSeconds
      : null;

  const safePermalink =
    typeof target.permalink === 'string' && target.permalink.startsWith('/programme/')
      ? target.permalink
      : permalink && permalink.startsWith('/programme/')
        ? permalink
        : '';

  return {
    vttUrl: engTrack.url,
    mtaDurationSeconds,
    programmeUrl: safePermalink ? `https://www.mta.tv${safePermalink}` : MTA_HOMEPAGE_URL,
  };
}

function parseVttTimestamp(raw) {
  const cleaned = String(raw || '').trim();
  const hms = cleaned.match(/^(\d{1,2}):(\d{2}):(\d{2})[.,](\d{3})$/);
  if (hms) {
    return Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3]) + Number(hms[4]) / 1000;
  }
  const ms = cleaned.match(/^(\d{1,2}):(\d{2})[.,](\d{3})$/);
  if (ms) {
    return Number(ms[1]) * 60 + Number(ms[2]) + Number(ms[3]) / 1000;
  }
  return NaN;
}

/**
 * Parses an official MTA WebVTT file into clean timestamped English caption cues,
 * stripping styling tags (e.g. `<c.yellow>`) and detecting when Huzoor (aba) begins
 * the sermon (Assalam-o-Alaikum / Tashahhud) for accurate fallback audio sync.
 */
export function parseWebVttCues(vttText) {
  if (typeof vttText !== 'string' || vttText.length < 10) {
    return {
      cues: [],
      sermonStartSeconds: null,
      sermonEndSeconds: null,
      fatihaEndSeconds: null,
      bodyStartSeconds: null,
      closingKhutbahStartSeconds: null,
    };
  }

  const normalized = vttText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const cues = [];

  for (const block of blocks) {
    if (cues.length >= MAX_CAPTION_CUES) break;
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    if (/^(?:WEBVTT|NOTE|STYLE|REGION)\b/i.test(lines[0])) continue;

    const arrowIdx = lines.findIndex((l) => l.includes('-->'));
    if (arrowIdx === -1) continue;

    const timeParts = lines[arrowIdx].split('-->');
    if (timeParts.length < 2) continue;
    const start = parseVttTimestamp(timeParts[0].trim());
    const endRaw = timeParts[1].trim().split(/\s+/)[0];
    const end = parseVttTimestamp(endRaw);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;

    const textRaw = lines.slice(arrowIdx + 1).join(' ');
    const stripped = textRaw
      .replace(/<\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}>/g, '')
      .replace(/<\/?(?:c(?:\.[^>\s]+)?|i|b|u|v(?:\s+[^>]*)?|lang(?:\s+[^>]*)?|ruby|rt)[^>]*>/gi, '')
      .replace(/<[^>]+>/g, '');
    const text = normalizeHonorifics(decodeHtmlEntities(stripped).replace(/\s+/g, ' ').trim());
    if (!text) continue;

    cues.push({
      start: Math.round(start * 100) / 100,
      end: Math.round(end * 100) / 100,
      text,
    });
  }

  const salaamCue = cues.find(
    (c) => c.start >= 60 && c.start <= 600 && /peace be upon you|assalam/i.test(c.text)
  );
  const fallbackCue = cues.find(
    (c) => c.start >= 150 && c.start <= 600 && /bear witness|i seek refuge/i.test(c.text)
  );
  const sermonStartSeconds = salaamCue?.start ?? fallbackCue?.start ?? null;

  // Locate Al-Fatihah ending ("gone astray") & first sermon body cue after Tashahhud/Fatihah
  const fatihaMin = (sermonStartSeconds ?? 0) + 35;
  const fatihaMax = (sermonStartSeconds ?? 0) + 150;
  const fatihaIdx = cues.findIndex(
    (c) => c.start >= fatihaMin && c.start <= fatihaMax && /gone astray|astray/i.test(c.text)
  );
  const fatihaEndSeconds = fatihaIdx >= 0 ? cues[fatihaIdx].end : null;
  const bodyStartSeconds =
    fatihaIdx >= 0 && cues[fatihaIdx + 1] ? cues[fatihaIdx + 1].start : null;

  // Anchor to the end of the closing Khutbah verse so MTA outro bumpers/credits never skew sync
  const lastCue = cues.length > 0 ? cues[cues.length - 1] : null;
  let closingCue = null;
  if (lastCue) {
    const minIdx = Math.max(0, cues.length - 12);
    const minStart = Math.max(0, lastCue.end - 90);
    for (let i = cues.length - 1; i >= minIdx; i -= 1) {
      const c = cues[i];
      if (c.start < minStart) break;
      if (/divine remembrance is the highest virtue|remember allah.*remember you|zikrullah/i.test(c.text)) {
        closingCue = c;
        break;
      }
    }
  }
  const sermonEndSeconds = closingCue?.end ?? lastCue?.end ?? null;

  // Locate start of closing Arabic Khutbah so English voiceover delta never shifts it
  let closingKhutbahStartSeconds = null;
  if (typeof sermonEndSeconds === 'number') {
    const minClosingStart = Math.max(0, sermonEndSeconds - 90);
    for (let i = 0; i < cues.length; i += 1) {
      const c = cues[i];
      if (c.start < minClosingStart || c.start > sermonEndSeconds) continue;
      if (/o servants of allah|verily,\s*allah commands you to act with justice/i.test(c.text)) {
        closingKhutbahStartSeconds = c.start;
        break;
      }
    }
  }

  return {
    cues,
    sermonStartSeconds,
    sermonEndSeconds,
    fatihaEndSeconds,
    bodyStartSeconds,
    closingKhutbahStartSeconds,
  };
}

/**
 * Extracts exact MP3 duration, first audio frame byte offset, and byte rate from the first ~16KB
 * of an MP3 stream using its Xing/Info VBR/LAME frame count header, falling back to CBR byte rate.
 */
export function parseMp3InfoFromHeader(bytes, totalBytes = 0) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4) return null;

  let pos = 0;
  // Skip leading ID3v2 tag if present (synchsafe 4-byte integer)
  if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const tagSize =
      ((bytes[6] & 0x7f) << 21) |
      ((bytes[7] & 0x7f) << 14) |
      ((bytes[8] & 0x7f) << 7) |
      (bytes[9] & 0x7f);
    pos = 10 + tagSize;
  }

  const bitrateTableV1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
  const bitrateTableV2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
  const sampleRateMap = {
    3: [44100, 48000, 32000],
    2: [22050, 24000, 16000],
    0: [11025, 12000, 8000],
  };

  while (pos < bytes.length - 4) {
    if (bytes[pos] === 0xff && (bytes[pos + 1] & 0xe0) === 0xe0) {
      const b1 = bytes[pos + 1];
      const b2 = bytes[pos + 2];
      const b3 = bytes[pos + 3];
      const ver = (b1 >> 3) & 0x03; // 3=MPEG1, 2=MPEG2, 0=MPEG2.5
      const layer = (b1 >> 1) & 0x03; // 1=Layer III
      const brIdx = (b2 >> 4) & 0x0f;
      const srIdx = (b2 >> 2) & 0x03;
      const chMode = (b3 >> 6) & 0x03;

      if (ver !== 1 && layer === 1 && brIdx >= 1 && brIdx <= 14 && srIdx >= 0 && srIdx <= 2) {
        const bitrateBps = (ver === 3 ? bitrateTableV1[brIdx] : bitrateTableV2[brIdx]) * 1000;
        const bytesPerSec = bitrateBps / 8;
        const sampleRate = sampleRateMap[ver][srIdx];
        const samplesPerFrame = ver === 3 ? 1152 : 576;
        const sideLen = ver === 3 ? (chMode === 3 ? 17 : 32) : chMode === 3 ? 9 : 17;
        const tagOff = pos + 4 + sideLen;

        if (tagOff + 12 <= bytes.length) {
          const tag = String.fromCharCode(
            bytes[tagOff],
            bytes[tagOff + 1],
            bytes[tagOff + 2],
            bytes[tagOff + 3]
          );
          if (tag === 'Xing' || tag === 'Info') {
            const flags =
              ((bytes[tagOff + 4] << 24) >>> 0) |
              (bytes[tagOff + 5] << 16) |
              (bytes[tagOff + 6] << 8) |
              bytes[tagOff + 7];
            if ((flags & 1) !== 0) {
              const frames =
                ((bytes[tagOff + 8] << 24) >>> 0) |
                (bytes[tagOff + 9] << 16) |
                (bytes[tagOff + 10] << 8) |
                bytes[tagOff + 11];
              if (frames > 0 && sampleRate > 0) {
                const dur = (frames * samplesPerFrame) / sampleRate;
                if (dur >= 300 && dur <= 10800) {
                  return {
                    durationSeconds: Math.round(dur * 100) / 100,
                    audioStartByte: pos,
                    bytesPerSec,
                  };
                }
              }
            }
          }
        }

        if (totalBytes > pos && bytesPerSec > 0) {
          const dur = (totalBytes - pos) / bytesPerSec;
          if (dur >= 300 && dur <= 10800) {
            return {
              durationSeconds: Math.round(dur * 100) / 100,
              audioStartByte: pos,
              bytesPerSec,
            };
          }
        }
        return null;
      }
    }
    pos += 1;
  }

  return null;
}

export function parseMp3DurationFromHeader(bytes, totalBytes = 0) {
  return parseMp3InfoFromHeader(bytes, totalBytes)?.durationSeconds ?? null;
}

function readBitsBigEndian(buf, byteOff, bitStart, count) {
  let val = 0;
  for (let i = 0; i < count; i += 1) {
    const b = bitStart + i;
    val = (val << 1) | ((buf[byteOff + (b >> 3)] >> (7 - (b & 7))) & 1);
  }
  return val;
}

/**
 * Zero-dependency MP3 frame loudness proxy: extracts MPEG-1 Layer III granule-0 channel-0
 * `global_gain` values and averages them into ~0.24s (10-frame) buckets.
 */
function extractQuarterSecMp3Gains(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 40) return [];
  const brV1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
  const srMap = [44100, 48000, 32000];
  const frames = [];
  let pos = 0;

  while (pos < bytes.length - 40) {
    if (bytes[pos] === 0xff && (bytes[pos + 1] & 0xe0) === 0xe0) {
      const ver = (bytes[pos + 1] >> 3) & 3;
      const layer = (bytes[pos + 1] >> 1) & 3;
      const crc = (bytes[pos + 1] & 1) === 0;
      const brIdx = (bytes[pos + 2] >> 4) & 15;
      const srIdx = (bytes[pos + 2] >> 2) & 3;
      const pad = (bytes[pos + 2] >> 1) & 1;
      const chMode = (bytes[pos + 3] >> 6) & 3;
      if (ver === 3 && layer === 1 && brIdx >= 1 && brIdx <= 14 && srIdx <= 2) {
        const kbps = brV1[brIdx];
        const sr = srMap[srIdx];
        const flen = Math.floor((144000 * kbps) / sr) + pad;
        const sideOff = pos + 4 + (crc ? 2 : 0);
        if (pos + flen <= bytes.length && sideOff + 17 <= bytes.length) {
          const isMono = chMode === 3;
          const g0Bit = isMono ? 39 : 41;
          frames.push(readBitsBigEndian(bytes, sideOff, g0Bit, 8));
          pos += flen;
          continue;
        }
      }
    }
    pos += 1;
  }

  const perQ = 10; // ~0.24s per bucket at 48kHz
  const out = [];
  for (let i = 0; i + perQ <= frames.length; i += perQ) {
    let sum = 0;
    for (let j = 0; j < perQ; j += 1) sum += frames[i + j];
    out.push(sum / perQ);
  }
  return out;
}

async function fetchAlIslamMp3Info(dateISO, lang, fetchImpl) {
  if (typeof dateISO !== 'string' || !SERMON_DATE_RE.test(dateISO)) return null;
  if (lang !== 'UR' && lang !== 'EN') return null;
  const compactDate = dateISO.replace(/-/g, '');
  const mp3Url = `https://files.alislam.cloud/audio/fs/FSA${compactDate}-${lang}.mp3`;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetchImpl(mp3Url, {
        headers: {
          'User-Agent': USER_AGENT,
          Range: 'bytes=0-16383',
        },
        signal: AbortSignal.timeout(7_000),
      });
      if (!res.ok) continue;
      const contentRange = res.headers.get('content-range') || '';
      const rangeMatch = contentRange.match(/\/(\d+)\s*$/);
      const totalBytes = rangeMatch
        ? Number(rangeMatch[1])
        : Number(res.headers.get('content-length') || '0');
      const buf = await res.arrayBuffer();
      const info = parseMp3InfoFromHeader(
        new Uint8Array(buf),
        Number.isFinite(totalBytes) ? totalBytes : 0
      );
      if (info) return info;
    } catch {
      // Retry once on transient network/cold-start timeout
    }
  }
  return null;
}

async function detectEnglishBodyDeltaSeconds(
  dateISO,
  { fatihaEndAudioSec, bodyStartAudioSec, urInfo, enInfo },
  fetchImpl
) {
  if (
    typeof dateISO !== 'string' ||
    !SERMON_DATE_RE.test(dateISO) ||
    !urInfo ||
    !enInfo ||
    !Number.isFinite(fatihaEndAudioSec) ||
    !Number.isFinite(bodyStartAudioSec) ||
    !(urInfo.bytesPerSec > 0) ||
    !(enInfo.bytesPerSec > 0)
  ) {
    return null;
  }

  const compactDate = dateISO.replace(/-/g, '');
  const t0 = Math.max(0, Math.floor(fatihaEndAudioSec + 0.5));
  const t1 = Math.ceil(bodyStartAudioSec + 12);
  if (t1 <= t0 + 3) return null;

  const urStart = Math.floor(urInfo.audioStartByte + t0 * urInfo.bytesPerSec);
  const urEnd = Math.floor(urInfo.audioStartByte + t1 * urInfo.bytesPerSec);
  const enStart = Math.floor(enInfo.audioStartByte + t0 * enInfo.bytesPerSec);
  const enEnd = Math.floor(enInfo.audioStartByte + t1 * enInfo.bytesPerSec);

  const reqHeaders = (s, e) => ({
    'User-Agent': USER_AGENT,
    Range: `bytes=${s}-${e}`,
  });

  try {
    const [resUr, resEn] = await Promise.all([
      fetchImpl(`https://files.alislam.cloud/audio/fs/FSA${compactDate}-UR.mp3`, {
        headers: reqHeaders(urStart, urEnd),
        signal: AbortSignal.timeout(7_000),
      }),
      fetchImpl(`https://files.alislam.cloud/audio/fs/FSA${compactDate}-EN.mp3`, {
        headers: reqHeaders(enStart, enEnd),
        signal: AbortSignal.timeout(7_000),
      }),
    ]);
    if (!resUr.ok || !resEn.ok) return null;

    const [bufUr, bufEn] = await Promise.all([resUr.arrayBuffer(), resEn.arrayBuffer()]);
    const qUr = extractQuarterSecMp3Gains(new Uint8Array(bufUr));
    const qEn = extractQuarterSecMp3Gains(new Uint8Array(bufEn));
    const n = Math.min(qUr.length, qEn.length);
    if (n < 8) return null;

    let detectedEnStart = null;
    for (let i = 0; i < n - 1; i += 1) {
      const d0 = qEn[i] - qUr[i];
      const d1 = qEn[i + 1] - qUr[i + 1];
      if ((d0 >= 8 && d1 >= 5 && qEn[i] >= 150) || (d0 >= 10 && qEn[i] >= 152)) {
        detectedEnStart = t0 + i * 0.24;
        break;
      }
    }
    if (detectedEnStart === null) return null;

    const rawDelta = Math.round((detectedEnStart - bodyStartAudioSec) * 100) / 100;
    return Math.max(-12, Math.min(10, rawDelta));
  } catch {
    return null;
  }
}

export function createFridaySermonStore({
  config = null,
  dataDir = null,
  geminiApiKey = '',
  objectStore = null,
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
} = {}) {
  const resolvedDataDir = dataDir ?? config?.dataDir ?? null;
  const resolvedGeminiKey = geminiApiKey || config?.geminiApiKey || '';
  const store = createStandaloneCacheStore({ dataDir: resolvedDataDir, injectedStore: objectStore });
  const storageKey = 'friday-sermon-latest.json';

  let memoryCache = null;
  let inFlightRefresh = null;
  const archiveLru = new Map();
  const archiveYearLru = new Map();
  const mtaIndexCache = { fetchedAtMs: 0, byDate: new Map() };
  let inFlightMtaIndex = null;
  const kidsCache = { fetchedAtMs: 0, episodes: [] };
  let inFlightKids = null;
  const captionsLru = new Map();

  function rememberArchiveYear(year, entry) {
    if (archiveYearLru.has(year)) archiveYearLru.delete(year);
    archiveYearLru.set(year, entry);
    while (archiveYearLru.size > ARCHIVE_YEAR_LRU_LIMIT) {
      const oldestKey = archiveYearLru.keys().next().value;
      if (oldestKey !== undefined) archiveYearLru.delete(oldestKey);
    }
  }

  function rememberArchiveSermon(dateISO, sermon) {
    if (archiveLru.has(dateISO)) {
      archiveLru.delete(dateISO);
    }
    archiveLru.set(dateISO, sermon);
    while (archiveLru.size > ARCHIVE_MEMORY_LRU_LIMIT) {
      const oldestKey = archiveLru.keys().next().value;
      if (oldestKey !== undefined) archiveLru.delete(oldestKey);
    }
  }

  function rememberCaptions(dateISO, entry) {
    if (captionsLru.has(dateISO)) {
      captionsLru.delete(dateISO);
    }
    captionsLru.set(dateISO, entry);
    while (captionsLru.size > ARCHIVE_CAPTIONS_LRU_LIMIT) {
      const oldestKey = captionsLru.keys().next().value;
      if (oldestKey !== undefined) captionsLru.delete(oldestKey);
    }
  }

  function isSermonWithinRecentCaptionWindow(dateISO, nowMs) {
    if (!SERMON_DATE_RE.test(dateISO || '')) return false;
    const [y, m, d] = dateISO.split('-').map(Number);
    const sermonMs = Date.UTC(y, m - 1, d);
    return nowMs - sermonMs <= RECENT_CAPTION_WINDOW_MS;
  }

  async function getMtaIndex({ force = false } = {}) {
    const nowMs = now();
    if (
      !force &&
      mtaIndexCache.fetchedAtMs > 0 &&
      nowMs - mtaIndexCache.fetchedAtMs < MTA_INDEX_TTL_MS &&
      mtaIndexCache.byDate.size > 0
    ) {
      return mtaIndexCache.byDate;
    }

    if (inFlightMtaIndex) {
      return inFlightMtaIndex;
    }

    inFlightMtaIndex = (async () => {
      try {
        const reqOpts = {
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'text/html,application/xhtml+xml',
          },
          signal: AbortSignal.timeout(MTA_FETCH_TIMEOUT_MS),
        };
        const [homeRes, brandRes] = await Promise.allSettled([
          fetchImpl(MTA_HOMEPAGE_URL, reqOpts),
          fetchImpl(MTA_SERMON_BRAND_URL, reqOpts),
        ]);
        const nextMap = new Map();
        const ingest = async (settled) => {
          if (settled.status !== 'fulfilled' || !settled.value.ok) return;
          const html = await settled.value.text();
          for (const item of parseMtaHomepageSermons(html)) {
            const prev = nextMap.get(item.recordDate);
            nextMap.set(item.recordDate, {
              ...prev,
              ...item,
              durationSeconds: item.durationSeconds ?? prev?.durationSeconds ?? null,
            });
          }
        };
        await ingest(brandRes);
        await ingest(homeRes);
        if (nextMap.size > 0) {
          mtaIndexCache.byDate = nextMap;
          mtaIndexCache.fetchedAtMs = now();
        }
      } catch {
        // Non-fatal: keep stale index or empty map
      } finally {
        inFlightMtaIndex = null;
      }
      return mtaIndexCache.byDate;
    })();

    return inFlightMtaIndex;
  }

  async function resolveMtaCaptionsMetaForDate(dateISO, { forceIndex = false } = {}) {
    const checkedAt = new Date(now()).toISOString();
    try {
      const index = await getMtaIndex({ force: forceIndex });
      const episode = index.get(dateISO);
      if (!episode?.permalink) {
        return {
          available: false,
          vttUrl: null,
          programmeUrl: null,
          mtaDurationSeconds: null,
          checkedAt,
        };
      }

      const programmeUrl = `https://www.mta.tv${episode.permalink}`;
      if (!isAllowedMtaAssetUrl(programmeUrl)) {
        return {
          available: false,
          vttUrl: null,
          programmeUrl: null,
          mtaDurationSeconds: episode.durationSeconds ?? null,
          checkedAt,
        };
      }

      const res = await fetchImpl(programmeUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml',
        },
        signal: AbortSignal.timeout(MTA_FETCH_TIMEOUT_MS),
      });
      if (!res.ok) {
        return {
          available: false,
          vttUrl: null,
          programmeUrl,
          mtaDurationSeconds: episode.durationSeconds ?? null,
          checkedAt,
        };
      }

      const html = await res.text();
      const meta = parseMtaProgrammeCaptionsMeta(html, episode.permalink);
      if (!meta) {
        return {
          available: false,
          vttUrl: null,
          programmeUrl,
          mtaDurationSeconds: episode.durationSeconds ?? null,
          checkedAt,
        };
      }

      return {
        available: true,
        vttUrl: meta.vttUrl,
        programmeUrl: meta.programmeUrl || programmeUrl,
        mtaDurationSeconds: meta.mtaDurationSeconds ?? episode.durationSeconds ?? null,
        checkedAt,
      };
    } catch {
      return {
        available: false,
        vttUrl: null,
        programmeUrl: null,
        mtaDurationSeconds: null,
        checkedAt,
      };
    }
  }

  async function readPersisted() {
    if (memoryCache) return memoryCache;
    try {
      const raw = await store.getObject(storageKey);
      if (raw && raw.body) {
        const parsed = JSON.parse(raw.body);
        if (parsed && parsed.sermon && typeof parsed.sermon.sermonDate === 'string') {
          memoryCache = parsed;
          return parsed;
        }
      }
    } catch {
      // Treat corrupted or absent cache as miss
    }
    return null;
  }

  async function writePersisted(record) {
    memoryCache = record;
    try {
      await store.putObject(storageKey, JSON.stringify(record));
    } catch {
      // Non-fatal: in-memory cache still serves requests
    }
  }

  async function refreshFromAlIslam({ force = false } = {}) {
    const existing = await readPersisted();
    const nowMs = now();
    if (!force && isCacheFresh(existing, nowMs)) {
      return { record: existing, refreshed: false, stale: false };
    }

    if (inFlightRefresh) {
      return inFlightRefresh;
    }

    inFlightRefresh = (async () => {
      try {
        const res = await fetchImpl(ALISLAM_LATEST_SERMON_URL, {
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'text/html,application/xhtml+xml',
          },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!res.ok) {
          throw new Error(`Al Islam responded with HTTP ${res.status}`);
        }
        const html = await res.text();
        const parsed = parseAlIslamFridaySermonHtml(html);
        const nowISO = new Date(now()).toISOString();

        // Pull lightweight recent weekly dates/titles list (no per-week parsing or AI!)
        const recentSermons = await fetchRecentWeeklySermonList(parsed, fetchImpl);

        // Reuse existing quiz & highlights if the sermon date & synopsis hash haven't changed
        const sameSermon =
          existing?.sermon?.sermonDate === parsed.sermonDate &&
          existing?.sermon?.contentHash === parsed.contentHash &&
          Array.isArray(existing?.sermon?.questions) &&
          existing.sermon.questions.length >= 3;

        if (
          sameSermon &&
          (!force || existing.sermon.generationMode === 'gemini-grounded' || existing.sermon.generationMode === 'atfal-usa-form' || !resolvedGeminiKey)
        ) {
          let nextQuestions = existing.sermon.questions;
          let nextGenerationMode = existing.sermon.generationMode || 'synopsis-extracted';
          let nextQuizSource = existing.sermon.quizSource || 'alislam-synopsis';
          let nextQuizSourceLabel = existing.sermon.quizSourceLabel || 'Al Islam Synopsis';
          let nextQuizSourceUrl = existing.sermon.quizSourceUrl || existing.sermon.sourceUrl;
          let nextQuizFormUrl = existing.sermon.quizFormUrl || null;
          let nextAtfalCheckedAt = existing.sermon.atfalQuizCheckedAt || null;

          const needsSchemaUpgrade = Number(existing.schemaVersion || 0) < LATEST_SCHEMA_VERSION;
          const atfalCheckedMs = Date.parse(nextAtfalCheckedAt || '');
          const shouldTryAtfalQuiz =
            nextGenerationMode !== 'atfal-usa-form' &&
            (needsSchemaUpgrade ||
              force ||
              !Number.isFinite(atfalCheckedMs) ||
              now() - atfalCheckedMs >= ATFAL_QUIZ_RECHECK_TTL_MS);

          if (shouldTryAtfalQuiz) {
            nextAtfalCheckedAt = nowISO;
            const atfalResult = await fetchAndGroundAtfalUsaQuiz(
              parsed,
              resolvedGeminiKey,
              fetchImpl
            );
            if (atfalResult.matched && Array.isArray(atfalResult.questions) && atfalResult.questions.length >= 2) {
              nextQuestions = atfalResult.questions;
              nextGenerationMode = 'atfal-usa-form';
              nextQuizSource = 'atfal-usa';
              nextQuizSourceLabel = 'Atfal USA Weekly Quiz';
              nextQuizSourceUrl = ATFAL_USA_QUIZ_URL;
              nextQuizFormUrl = atfalResult.formUrl || ATFAL_USA_QUIZ_URL;
            }
          }

          let nextCaptionsMeta = existing.sermon.captionsMeta || null;
          const captionsCheckedMs = Date.parse(nextCaptionsMeta?.checkedAt || '');
          const shouldRecheckCaptions =
            !nextCaptionsMeta?.available &&
            (!Number.isFinite(captionsCheckedMs) ||
              now() - captionsCheckedMs >= CAPTIONS_PENDING_RECENT_TTL_MS ||
              force);

          if (shouldRecheckCaptions) {
            nextCaptionsMeta = await resolveMtaCaptionsMetaForDate(parsed.sermonDate, {
              forceIndex: force,
            });
          }

          const refreshedRecord = {
            ...existing,
            schemaVersion: LATEST_SCHEMA_VERSION,
            lastCheckedAt: nowISO,
            sourceUrl: ALISLAM_LATEST_SERMON_URL,
            recentSermons:
              recentSermons.length > 0 ? recentSermons : existing.recentSermons || [],
            sermon: {
              ...existing.sermon,
              questions: nextQuestions,
              generationMode: nextGenerationMode,
              quizSource: nextQuizSource,
              quizSourceLabel: nextQuizSourceLabel,
              quizSourceUrl: nextQuizSourceUrl,
              quizFormUrl: nextQuizFormUrl,
              atfalQuizCheckedAt: nextAtfalCheckedAt,
              captionsMeta: nextCaptionsMeta,
              captionsAvailable: Boolean(nextCaptionsMeta?.available),
            },
          };
          await writePersisted(refreshedRecord);
          return { record: refreshedRecord, refreshed: true, stale: false };
        }

        let enriched = null;
        if (resolvedGeminiKey) {
          try {
            enriched = await generateGroundedQuizWithGemini(parsed, config.geminiApiKey, fetchImpl);
          } catch {
            enriched = null;
          }
        }
        if (!enriched) {
          enriched = buildFallbackWeeklyQuiz(parsed);
        }

        let finalQuestions = enriched.questions;
        let finalGenerationMode = enriched.generationMode;
        let quizSource = 'alislam-synopsis';
        let quizSourceLabel = 'Al Islam Synopsis';
        let quizSourceUrl = parsed.sourceUrl;
        let quizFormUrl = null;
        const atfalResult = await fetchAndGroundAtfalUsaQuiz(
          parsed,
          resolvedGeminiKey,
          fetchImpl
        );
        if (atfalResult.matched && Array.isArray(atfalResult.questions) && atfalResult.questions.length >= 2) {
          finalQuestions = atfalResult.questions;
          finalGenerationMode = 'atfal-usa-form';
          quizSource = 'atfal-usa';
          quizSourceLabel = 'Atfal USA Weekly Quiz';
          quizSourceUrl = ATFAL_USA_QUIZ_URL;
          quizFormUrl = atfalResult.formUrl || ATFAL_USA_QUIZ_URL;
        }

        const captionsMeta = await resolveMtaCaptionsMetaForDate(parsed.sermonDate, {
          forceIndex: force,
        });

        const nextRecord = {
          schemaVersion: LATEST_SCHEMA_VERSION,
          lastCheckedAt: nowISO,
          fetchedAt: nowISO,
          sourceUrl: ALISLAM_LATEST_SERMON_URL,
          recentSermons,
          sermon: {
            ...parsed,
            highlights: enriched.highlights,
            talkTogetherPrompt: enriched.talkTogetherPrompt,
            questions: finalQuestions,
            generationMode: finalGenerationMode,
            quizSource,
            quizSourceLabel,
            quizSourceUrl,
            quizFormUrl,
            atfalQuizCheckedAt: nowISO,
            captionsMeta,
            captionsAvailable: Boolean(captionsMeta?.available),
          },
        };
        await writePersisted(nextRecord);
        return { record: nextRecord, refreshed: true, stale: false };
      } catch (err) {
        if (existing) {
          return {
            record: existing,
            refreshed: false,
            stale: true,
            error: err instanceof Error ? err.message : 'Upstream fetch failed',
          };
        }
        return {
          record: null,
          refreshed: false,
          stale: true,
          error: err instanceof Error ? err.message : 'Upstream fetch failed',
        };
      } finally {
        inFlightRefresh = null;
      }
    })();

    return inFlightRefresh;
  }

  async function getLatest() {
    const result = await refreshFromAlIslam({ force: false });
    const nowMs = now();
    if (!result.record) {
      return {
        available: false,
        sermon: null,
        recentSermons: [],
        meta: {
          lastCheckedAt: new Date(nowMs).toISOString(),
          stale: true,
          isNewThisWeek: false,
          refreshIntervalHours: 24,
        },
      };
    }
    const rec = result.record;
    const recentSermons =
      Array.isArray(rec.recentSermons) && rec.recentSermons.length > 0
        ? rec.recentSermons
        : [
            {
              sermonDate: rec.sermon.sermonDate,
              displayDate: rec.sermon.displayDate,
              shortDate: rec.sermon.shortDate,
              title: rec.sermon.title,
              sourceUrl: rec.sermon.sourceUrl,
            },
          ];
    const expected = getExpectedLatestFridayUK(nowMs);
    const pendingFridaySermon = rec.sermon.sermonDate < expected.sermonDate ? expected : null;
    let mtaUrl = rec.sermon.captionsMeta?.programmeUrl || null;
    if (!mtaUrl) {
      const mtaIndex = await getMtaIndex({ force: false });
      const ep = mtaIndex.get(rec.sermon.sermonDate);
      if (ep?.permalink) {
        const candidate = `https://www.mta.tv${ep.permalink}`;
        if (isAllowedMtaAssetUrl(candidate)) mtaUrl = candidate;
      }
    }
    return {
      available: true,
      sermon: { ...rec.sermon, mtaUrl },
      recentSermons,
      meta: {
        lastCheckedAt: rec.lastCheckedAt,
        fetchedAt: rec.fetchedAt || rec.lastCheckedAt,
        stale: Boolean(result.stale),
        refreshed: Boolean(result.refreshed),
        isNewThisWeek: computeIsNewThisWeek(rec.sermon.sermonDate, nowMs),
        pendingFridaySermon,
        refreshIntervalHours: 24,
        generationMode: rec.sermon.generationMode || 'synopsis-extracted',
      },
    };
  }

  /**
   * On-demand pass-through summary parser for previous weeks' Friday Sermons.
   * NEVER invokes Gemini AI and NEVER writes to R2 storage — only parses Al Islam's
   * official synopsis HTML on demand and holds a tiny 8-item in-memory LRU.
   */
  async function getByDate(dateISO) {
    if (typeof dateISO !== 'string' || !SERMON_DATE_RE.test(dateISO)) {
      return { available: false, status: 400, error: 'Invalid sermon date format (expected YYYY-MM-DD).' };
    }
    const year = Number(dateISO.slice(0, 4));
    if (!Number.isInteger(year) || year < 2003 || year > 2035) {
      return { available: false, status: 400, error: 'Sermon date out of supported range.' };
    }

    const existing = await readPersisted();
    if (existing?.sermon?.sermonDate === dateISO) {
      const mtaIndex = await getMtaIndex({ force: false });
      const ep = mtaIndex.get(dateISO);
      const mtaUrl =
        existing.sermon.captionsMeta?.programmeUrl ||
        (ep?.permalink && isAllowedMtaAssetUrl(`https://www.mta.tv${ep.permalink}`)
          ? `https://www.mta.tv${ep.permalink}`
          : null);
      return { available: true, sermon: { ...existing.sermon, mtaUrl }, cached: true };
    }

    if (archiveLru.has(dateISO)) {
      const cached = archiveLru.get(dateISO);
      rememberArchiveSermon(dateISO, cached);
      return { available: true, sermon: cached, cached: true };
    }

    try {
      const targetUrl = `https://www.alislam.org/friday-sermon/${dateISO}.html`;
      const res = await fetchImpl(targetUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml',
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) {
        return {
          available: false,
          status: res.status === 404 ? 404 : 502,
          error: 'Could not load that Friday Sermon summary from Al Islam.',
        };
      }
      const html = await res.text();
      const parsed = parseAlIslamFridaySermonHtml(html);
      // Zero AI calls for archived sermons — pure synopsis extraction only
      const extracted = buildFallbackWeeklyQuiz(parsed);
      const mtaIndex = await getMtaIndex({ force: false });
      const ep = mtaIndex.get(dateISO);
      const mtaUrl =
        ep?.permalink && isAllowedMtaAssetUrl(`https://www.mta.tv${ep.permalink}`)
          ? `https://www.mta.tv${ep.permalink}`
          : null;
      const sermon = {
        ...parsed,
        mtaUrl,
        highlights: extracted.highlights,
        talkTogetherPrompt: extracted.talkTogetherPrompt,
        questions: extracted.questions,
        generationMode: 'synopsis-extracted',
      };
      rememberArchiveSermon(dateISO, sermon);
      return { available: true, sermon, cached: false };
    } catch (err) {
      return {
        available: false,
        status: 502,
        error: err instanceof Error ? err.message : 'Unable to parse Friday Sermon summary.',
      };
    }
  }

  /**
   * Fetches and parses official MTA International English WebVTT captions for a Friday Sermon.
   * Re-checks recent sermons (< 10 days old) every 3 hours automatically while captions are pending.
   */
  async function getCaptionsByDate(dateISO) {
    if (typeof dateISO !== 'string' || !SERMON_DATE_RE.test(dateISO)) {
      return {
        available: false,
        status: 400,
        error: 'Invalid sermon date format (expected YYYY-MM-DD).',
      };
    }
    const year = Number(dateISO.slice(0, 4));
    if (!Number.isInteger(year) || year < 2003 || year > 2035) {
      return {
        available: false,
        status: 400,
        error: 'Sermon date out of supported range.',
      };
    }

    const nowMs = now();
    const isRecent = isSermonWithinRecentCaptionWindow(dateISO, nowMs);

    const cachedEntry = captionsLru.get(dateISO);
    if (cachedEntry) {
      const hasCompleteSync =
        typeof cachedEntry.payload.autoOffsetSeconds === 'number' &&
        typeof cachedEntry.payload.englishBodyDeltaSeconds === 'number';
      const ttlMs = cachedEntry.payload.available
        ? hasCompleteSync
          ? CAPTIONS_READY_TTL_MS
          : 2 * 60 * 1000
        : isRecent
          ? CAPTIONS_PENDING_RECENT_TTL_MS
          : CAPTIONS_PENDING_OLD_TTL_MS;
      if (nowMs - cachedEntry.cachedAtMs < ttlMs) {
        rememberCaptions(dateISO, cachedEntry);
        return cachedEntry.payload;
      }
    }

    const existing = await readPersisted();
    let meta = null;
    if (
      existing?.sermon?.sermonDate === dateISO &&
      existing.sermon.captionsMeta?.available &&
      isAllowedMtaAssetUrl(existing.sermon.captionsMeta.vttUrl)
    ) {
      meta = existing.sermon.captionsMeta;
    } else {
      meta = await resolveMtaCaptionsMetaForDate(dateISO);
    }

    if (meta?.available && isAllowedMtaAssetUrl(meta.vttUrl)) {
      try {
        const [vttRes, urInfo, enInfo] = await Promise.all([
          fetchImpl(meta.vttUrl, {
            headers: {
              'User-Agent': USER_AGENT,
              Accept: 'text/vtt,text/plain,*/*',
            },
            signal: AbortSignal.timeout(MTA_FETCH_TIMEOUT_MS),
          }),
          fetchAlIslamMp3Info(dateISO, 'UR', fetchImpl),
          fetchAlIslamMp3Info(dateISO, 'EN', fetchImpl),
        ]);
        if (vttRes.ok) {
          const vttText = await vttRes.text();
          const {
            cues,
            sermonStartSeconds,
            sermonEndSeconds,
            fatihaEndSeconds,
            bodyStartSeconds,
            closingKhutbahStartSeconds,
          } = parseWebVttCues(vttText);
          if (cues.length > 0) {
            const alIslamAudioDurationSeconds = urInfo?.durationSeconds ?? null;
            const alIslamEnAudioDurationSeconds = enInfo?.durationSeconds ?? null;
            const autoOffsetSeconds =
              typeof sermonEndSeconds === 'number' &&
              typeof alIslamAudioDurationSeconds === 'number' &&
              sermonEndSeconds > alIslamAudioDurationSeconds - 15 &&
              sermonEndSeconds - alIslamAudioDurationSeconds < 1200
                ? Math.round(Math.max(0, sermonEndSeconds - alIslamAudioDurationSeconds) * 100) / 100
                : null;

            let englishBodyDeltaSeconds = null;
            if (
              urInfo &&
              enInfo &&
              typeof autoOffsetSeconds === 'number' &&
              typeof fatihaEndSeconds === 'number' &&
              typeof bodyStartSeconds === 'number'
            ) {
              englishBodyDeltaSeconds = await detectEnglishBodyDeltaSeconds(
                dateISO,
                {
                  fatihaEndAudioSec: fatihaEndSeconds - autoOffsetSeconds,
                  bodyStartAudioSec: bodyStartSeconds - autoOffsetSeconds,
                  urInfo,
                  enInfo,
                },
                fetchImpl
              );
            }

            const payload = {
              available: true,
              pending: false,
              sermonDate: dateISO,
              source: 'mta-official-vtt',
              sourceUrl: meta.programmeUrl || MTA_HOMEPAGE_URL,
              mtaDurationSeconds: meta.mtaDurationSeconds ?? null,
              sermonStartSeconds,
              sermonEndSeconds,
              fatihaEndSeconds,
              bodyStartSeconds,
              closingKhutbahStartSeconds,
              alIslamAudioDurationSeconds,
              alIslamEnAudioDurationSeconds,
              autoOffsetSeconds,
              englishBodyDeltaSeconds,
              checkedAt: meta.checkedAt || new Date(nowMs).toISOString(),
              cues,
            };
            rememberCaptions(dateISO, { payload, cachedAtMs: nowMs });

            if (
              existing?.sermon?.sermonDate === dateISO &&
              !existing.sermon.captionsMeta?.available
            ) {
              await writePersisted({
                ...existing,
                sermon: {
                  ...existing.sermon,
                  captionsMeta: meta,
                  captionsAvailable: true,
                },
              });
            }

            return payload;
          }
        }
      } catch {
        // Fall through to pending / unavailable response
      }
    }

    const fallbackPayload = {
      available: false,
      pending: isRecent,
      sermonDate: dateISO,
      checkedAt: meta?.checkedAt || new Date(nowMs).toISOString(),
      message: isRecent
        ? 'Official English captions usually arrive a few days after Friday — we check automatically every few hours.'
        : 'Official English captions are not available for this recording.',
      cues: [],
    };
    rememberCaptions(dateISO, { payload: fallbackPayload, cachedAtMs: nowMs });
    return fallbackPayload;
  }

  async function getArchiveByYear(rawYear) {
    const currentYear = new Date(now()).getUTCFullYear();
    const availableYears = [];
    for (let y = currentYear; y >= MIN_ARCHIVE_YEAR; y -= 1) {
      availableYears.push(y);
    }
    const year = Number(rawYear);
    if (!Number.isInteger(year) || year < MIN_ARCHIVE_YEAR || year > currentYear) {
      return {
        available: false,
        status: 400,
        error: `Year must be between ${MIN_ARCHIVE_YEAR} and ${currentYear}.`,
      };
    }

    const nowMs = now();
    const cached = archiveYearLru.get(year);
    const ttl = year === currentYear ? ARCHIVE_CURRENT_YEAR_TTL_MS : ARCHIVE_PAST_YEAR_TTL_MS;
    if (cached && nowMs - cached.fetchedAtMs < ttl) {
      rememberArchiveYear(year, cached);
      return { available: true, year, availableYears, sermons: cached.sermons };
    }

    try {
      const res = await fetchImpl(`https://www.alislam.org/friday-sermon/year-${year}.html`, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml',
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) {
        if (cached) {
          return { available: true, year, availableYears, sermons: cached.sermons, stale: true };
        }
        return {
          available: false,
          status: res.status === 404 ? 404 : 502,
          error: 'Could not load that year archive from Al Islam.',
        };
      }
      const html = await res.text();
      const sermons = parseAlIslamYearArchiveHtml(html);
      rememberArchiveYear(year, { sermons, fetchedAtMs: nowMs });
      return { available: true, year, availableYears, sermons };
    } catch (err) {
      if (cached) {
        return { available: true, year, availableYears, sermons: cached.sermons, stale: true };
      }
      return {
        available: false,
        status: 502,
        error: err instanceof Error ? err.message : 'Unable to fetch archive year.',
      };
    }
  }

  async function getKidsEpisodes() {
    const nowMs = now();
    if (
      kidsCache.fetchedAtMs > 0 &&
      nowMs - kidsCache.fetchedAtMs < KIDS_EPISODES_TTL_MS &&
      kidsCache.episodes.length > 0
    ) {
      return {
        available: true,
        brandUrl: MTA_KIDS_BRAND_URL,
        episodes: kidsCache.episodes,
      };
    }
    if (inFlightKids) return inFlightKids;

    inFlightKids = (async () => {
      try {
        const res = await fetchImpl(MTA_KIDS_BRAND_URL, {
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'text/html,application/xhtml+xml',
          },
          signal: AbortSignal.timeout(MTA_FETCH_TIMEOUT_MS),
        });
        if (!res.ok) {
          return {
            available: kidsCache.episodes.length > 0,
            brandUrl: MTA_KIDS_BRAND_URL,
            episodes: kidsCache.episodes,
          };
        }
        const html = await res.text();
        const episodes = parseMtaKidsEpisodes(html);
        if (episodes.length > 0) {
          kidsCache.episodes = episodes;
          kidsCache.fetchedAtMs = now();
        }
        return {
          available: kidsCache.episodes.length > 0,
          brandUrl: MTA_KIDS_BRAND_URL,
          episodes: kidsCache.episodes,
        };
      } catch {
        return {
          available: kidsCache.episodes.length > 0,
          brandUrl: MTA_KIDS_BRAND_URL,
          episodes: kidsCache.episodes,
        };
      } finally {
        inFlightKids = null;
      }
    })();

    return inFlightKids;
  }

  return {
    getLatest,
    getByDate,
    getCaptionsByDate,
    getArchiveByYear,
    getKidsEpisodes,
    refreshFromAlIslam,
  };
}

export function createFridaySermonRouter({
  fridaySermonStore,
  requireStaff = null,
  cronSecret = '',
}) {
  const router = express.Router();

  // Public daily-cached endpoint for this week's live Friday Sermon summary & recent weekly index
  router.get('/latest', async (_req, res, next) => {
    try {
      const payload = await fridaySermonStore.getLatest();
      res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=900, stale-while-revalidate=3600');
      res.status(200).json(payload);
    } catch (err) {
      next(err);
    }
  });

  // Public on-demand pass-through summary parser for previous weeks (zero AI, zero R2 storage)
  router.get('/by-date/:date', async (req, res, next) => {
    try {
      const dateParam = String(req.params.date || '').trim();
      const result = await fridaySermonStore.getByDate(dateParam);
      if (!result.available) {
        res.status(result.status || 404).json({ available: false, error: result.error });
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400');
      res.status(200).json({ available: true, sermon: result.sermon });
    } catch (err) {
      next(err);
    }
  });

  // Public yearly archive index from Al Islam
  router.get('/archive/:year', async (req, res, next) => {
    try {
      const result = await fridaySermonStore.getArchiveByYear(req.params.year);
      if (!result.available) {
        res.status(result.status || 404).json({ available: false, error: result.error });
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=1800, s-maxage=14400, stale-while-revalidate=86400');
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  // Public live MTA Friday Sermon 4 Kids episode feed
  router.get('/kids', async (_req, res, next) => {
    try {
      const result = await fridaySermonStore.getKidsEpisodes();
      res.setHeader('Cache-Control', 'public, max-age=1800, s-maxage=3600, stale-while-revalidate=43200');
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  // Public cached endpoint for official MTA English WebVTT captions (auto-rechecked periodically while pending)
  router.get('/captions/:date', async (req, res, next) => {
    try {
      const dateParam = String(req.params.date || '').trim();
      const result = await fridaySermonStore.getCaptionsByDate(dateParam);
      if (result.status === 400) {
        res.status(400).json({ available: false, error: result.error });
        return;
      }
      const hasCompleteSync =
        typeof result.autoOffsetSeconds === 'number' &&
        typeof result.englishBodyDeltaSeconds === 'number';
      res.setHeader(
        'Cache-Control',
        result.available && hasCompleteSync
          ? 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400'
          : 'public, max-age=60, s-maxage=120, stale-while-revalidate=300'
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  // Daily Vercel Cron pulse (GET /api/friday-sermon/refresh)
  router.get('/refresh', async (req, res, next) => {
    try {
      const isVercelCron = req.headers['x-vercel-cron'] === '1';
      const authHeader = String(req.headers.authorization || '');
      const hasCronSecret =
        Boolean(cronSecret) && authHeader === `Bearer ${cronSecret}`;
      if (!isVercelCron && !hasCronSecret) {
        res.status(403).json({ error: 'Cron authorization required.' });
        return;
      }
      const result = await fridaySermonStore.refreshFromAlIslam({ force: true });
      res.status(200).json({
        ok: Boolean(result.record),
        refreshed: result.refreshed,
        stale: result.stale,
        sermonDate: result.record?.sermon?.sermonDate || null,
        title: result.record?.sermon?.title || null,
        recentCount: result.record?.recentSermons?.length || 0,
        captionsAvailable: Boolean(result.record?.sermon?.captionsAvailable),
      });
    } catch (err) {
      next(err);
    }
  });

  // Manual force-refresh endpoint for Master Admin / Content Moderator
  if (requireStaff) {
    router.post('/refresh', requireStaff, async (_req, res, next) => {
      try {
        await fridaySermonStore.refreshFromAlIslam({ force: true });
        const payload = await fridaySermonStore.getLatest();
        res.status(200).json(payload);
      } catch (err) {
        next(err);
      }
    });
  }

  return router;
}
