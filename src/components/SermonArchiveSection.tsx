import { useEffect, useMemo, useState } from 'react';
import {
  fetchFridaySermonArchive,
  type RecentFridaySermonItem,
} from '../services/fridaySermonService';
import {
  formatSermonListenLabel,
  formatSermonTime,
  useSermonAudio,
} from '../context/SermonAudioContext';
import { AppIcon, ChevronIcon, HonorificText } from './ui';

export interface SermonArchiveSectionProps {
  activeSermonDate: string | null;
  bookmarks: readonly RecentFridaySermonItem[];
  onSelectSermon: (dateISO: string) => void;
  onToggleBookmark: (item: RecentFridaySermonItem) => void;
  embedded?: boolean;
}

const MIN_ARCHIVE_YEAR = 2003;

function getDefaultYears(): number[] {
  const current = new Date().getUTCFullYear();
  const years: number[] = [];
  for (let y = current; y >= MIN_ARCHIVE_YEAR; y -= 1) {
    years.push(y);
  }
  return years;
}

export function SermonArchiveSection({
  activeSermonDate,
  bookmarks,
  onSelectSermon,
  onToggleBookmark,
  embedded = false,
}: SermonArchiveSectionProps) {
  const sermonAudio = useSermonAudio();
  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getUTCFullYear());
  const [mode, setMode] = useState<'year' | 'saved'>('year');
  const [availableYears, setAvailableYears] = useState<readonly number[]>(getDefaultYears);
  const [yearSermons, setYearSermons] = useState<readonly RecentFridaySermonItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState<string>('');
  const [expandedAll, setExpandedAll] = useState<boolean>(false);

  useEffect(() => {
    if (mode !== 'year') return undefined;
    let active = true;
    setLoading(true);
    setError(null);
    setExpandedAll(false);

    void fetchFridaySermonArchive(selectedYear).then((data) => {
      if (!active) return;
      setLoading(false);
      if (data?.available) {
        if (data.availableYears.length > 0) {
          setAvailableYears(data.availableYears);
        }
        setYearSermons(data.sermons);
      } else {
        setYearSermons([]);
        setError(`Could not load the ${selectedYear} archive from Al Islam right now.`);
      }
    });

    return () => {
      active = false;
    };
  }, [selectedYear, mode]);

  const bookmarkSet = useMemo(
    () => new Set(bookmarks.map((b) => b.sermonDate)),
    [bookmarks]
  );

  const sourceList = mode === 'saved' ? bookmarks : yearSermons;

  const filteredList = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sourceList;
    return sourceList.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.displayDate.toLowerCase().includes(q) ||
        item.sermonDate.includes(q)
    );
  }, [sourceList, query]);

  const visibleList =
    mode === 'year' && !query.trim() && !expandedAll
      ? filteredList.slice(0, 12)
      : filteredList;
  const hiddenCount = filteredList.length - visibleList.length;

  const quickYears = availableYears.slice(0, 6);

  const card = (
      <div className={`fs-archive-card${embedded ? ' fs-archive-card--embedded' : ''}`}>
        <div className="fs-archive-toolbar">
          <div className="fs-segmented" role="tablist" aria-label="Archive view">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'year'}
              className={`fs-seg-btn${mode === 'year' ? ' fs-seg-btn--active' : ''}`}
              onClick={() => setMode('year')}
            >
              By Year
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'saved'}
              className={`fs-seg-btn${mode === 'saved' ? ' fs-seg-btn--active' : ''}`}
              onClick={() => setMode('saved')}
            >
              Saved ({bookmarks.length})
            </button>
          </div>

          <label className="fs-search-box" aria-label="Filter sermons by title or date">
            <AppIcon name="search" size={15} className="fs-search-icon" />
            <input
              type="search"
              className="fs-search-input"
              placeholder={mode === 'saved' ? 'Filter saved sermons…' : `Search ${selectedYear} sermons…`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>

        {mode === 'year' && (
          <div className="fs-year-row" aria-label="Choose archive year">
            <div className="fs-year-pills">
              {quickYears.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  className={`fs-year-pill${selectedYear === yr ? ' fs-year-pill--active' : ''}`}
                  aria-pressed={selectedYear === yr}
                  onClick={() => setSelectedYear(yr)}
                >
                  {yr}
                </button>
              ))}
            </div>
            <label className="fs-year-select-wrap">
              <span className="fs-year-select-label">Earlier</span>
              <select
                className="fs-year-select"
                aria-label="Select any archive year"
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
              >
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {loading ? (
          <div className="fs-archive-status" role="status" aria-live="polite">
            <AppIcon name="spinner" size={16} className="sap-spin" />
            <span>Loading {selectedYear} Friday Sermons…</span>
          </div>
        ) : error ? (
          <div className="fs-archive-status" role="alert">
            {error}
          </div>
        ) : filteredList.length === 0 ? (
          <div className="fs-archive-status">
            {mode === 'saved' && bookmarks.length === 0
              ? 'No saved sermons yet. Tap the star icon on any Friday Sermon to keep it here for quick reading.'
              : 'No Friday Sermons matched your filter.'}
          </div>
        ) : (
          <>
            <ul className="fs-archive-list" role="list">
              {visibleList.map((item) => {
                const isActive = activeSermonDate === item.sermonDate;
                const isSaved = bookmarkSet.has(item.sermonDate);
                const listenRec = sermonAudio.getListenRecord(item.sermonDate);
                const savedProg = sermonAudio.getSavedProgress(item.sermonDate);

                return (
                  <li
                    key={item.sermonDate}
                    className={`fs-archive-row${isActive ? ' fs-archive-row--active' : ''}`}
                  >
                    <button
                      type="button"
                      className="fs-archive-select-btn"
                      onClick={() => onSelectSermon(item.sermonDate)}
                      aria-current={isActive ? 'true' : undefined}
                    >
                      <span className="fs-archive-date">{item.displayDate}</span>
                      <span className="fs-archive-title">
                        <HonorificText text={item.title} />
                      </span>
                      <span className="fs-archive-row-meta">
                        {listenRec && listenRec.listenCount > 0 ? (
                          <span className="fs-mini-badge fs-mini-badge--sage">
                            <AppIcon name="check" size={11} strokeWidth={2.7} />
                            <span className="fs-pill-text">
                              {formatSermonListenLabel(listenRec.listenCount, true)}
                            </span>
                          </span>
                        ) : savedProg ? (
                          <span className="fs-mini-badge">
                            <span className="fs-pill-text">
                              Paused · {formatSermonTime(savedProg.currentTime)}
                            </span>
                          </span>
                        ) : null}
                      </span>
                      <ChevronIcon direction="right" size={15} className="fs-archive-chevron" />
                    </button>

                    <button
                      type="button"
                      className={`fs-bookmark-btn${isSaved ? ' fs-bookmark-btn--active' : ''}`}
                      aria-label={isSaved ? `Remove ${item.displayDate} from saved` : `Save ${item.displayDate}`}
                      aria-pressed={isSaved}
                      title={isSaved ? 'Remove bookmark' : 'Save sermon'}
                      onClick={() => onToggleBookmark(item)}
                    >
                      <AppIcon name={isSaved ? 'star-filled' : 'star'} size={16} />
                    </button>
                  </li>
                );
              })}
            </ul>

            {hiddenCount > 0 && (
              <div className="fs-archive-more">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setExpandedAll(true)}
                >
                  Show all {filteredList.length} sermons from {selectedYear}
                </button>
              </div>
            )}
          </>
        )}

        {embedded && (
          <div className="fs-fs4kids-footer">
            <a
              href="https://www.alislam.org/friday-sermon/archives/"
              target="_blank"
              rel="noopener noreferrer"
              className="fs-text-link"
            >
              <span>Full Al Islam Index</span>
              <AppIcon name="external-link" size={14} />
            </a>
          </div>
        )}
      </div>
  );

  if (embedded) {
    return card;
  }

  return (
    <section
      id="archive"
      className="fs-section"
      aria-labelledby="fs-archive-heading"
    >
      <div className="fs-section-head">
        <div className="fs-section-head-copy">
          <span className="fs-kicker">Full Al Islam Archive · 2003–Present</span>
          <h2 id="fs-archive-heading" className="fs-section-title">
            Browse Past Sermons
          </h2>
          <p className="fs-section-sub">
            Search any Friday Sermon by topic or year, or revisit the ones saved for the active profile.
          </p>
        </div>
        <a
          href="https://www.alislam.org/friday-sermon/archives/"
          target="_blank"
          rel="noopener noreferrer"
          className="fs-text-link"
        >
          <span>Full Al Islam Index</span>
          <AppIcon name="external-link" size={14} />
        </a>
      </div>
      {card}
    </section>
  );
}

export default SermonArchiveSection;
