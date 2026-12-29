// src/components/SermonAudioPlayer.tsx — Branded Inline Friday Sermon Audio Player
// & Epidemic Sound-style Persistent Sticky Bottom Dock.

import { useEffect, useState } from 'react';
import {
  SERMON_PLAYBACK_RATES,
  buildSermonDownloadFilename,
  formatSermonListenLabel,
  formatSermonTime,
  useSermonAudio,
  type SermonAudioLang,
} from '../context/SermonAudioContext';
import { HonorificText, AppIcon, ChevronIcon } from './ui';
import { SermonCaptionsPanel } from './SermonCaptionsPanel';
import { SermonPopoutPlayer } from './SermonPopoutPlayer';
import '../styles/sermon-audio-player.css';

function PopoutIcon({ size = 14 }: { size?: number }) {
  return <AppIcon name="popout" size={size} strokeWidth={2.1} />;
}

function PlayIcon({ size = 18 }: { size?: number }) {
  return <AppIcon name="play" size={size} />;
}

function PauseIcon({ size = 18 }: { size?: number }) {
  return <AppIcon name="pause" size={size} />;
}

function SpinnerIcon({ size = 18 }: { size?: number }) {
  return <AppIcon name="spinner" size={size} strokeWidth={2.5} className="sap-spin" />;
}

function VolumeIcon({ muted }: { muted: boolean }) {
  return <AppIcon name={muted ? 'volume-muted' : 'volume'} size={16} strokeWidth={2.1} />;
}

function DownloadIcon() {
  return <AppIcon name="download" size={15} strokeWidth={2.2} />;
}

function CloseIcon() {
  return <AppIcon name="close" size={15} strokeWidth={2.3} />;
}

function RestartIcon() {
  return <AppIcon name="restart" size={14} strokeWidth={2.2} />;
}

export interface InlineSermonAudioPlayerProps {
  sermon: {
    sermonDate: string;
    displayDate: string;
    shortDate: string;
    title: string;
    audioEnUrl: string | null;
    audioUrUrl: string | null;
    sourceUrl: string;
  };
  lang: SermonAudioLang;
  onChangeLang: (lang: SermonAudioLang) => void;
  onHide?: () => void;
}

export function SermonAudioPlayer({
  sermon,
  lang,
  onChangeLang,
  onHide,
}: InlineSermonAudioPlayerProps) {
  const {
    track,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    playbackRate,
    isMuted,
    error,
    resumedFromSeconds,
    getListenRecord,
    justCompletedSermon,
    playTrack,
    togglePlay,
    seek,
    skipBy,
    restartFromBeginning,
    setPlaybackRate,
    toggleMute,
    stopAndClose,
    registerInlinePlayer,
    captionsOpen,
    setCaptionsOpen,
    toggleCaptions,
    isPopoutOpen,
    isPopoutSupported,
    popoutError,
    togglePopout,
  } = useSermonAudio();

  const targetUrl = lang === 'en' ? sermon.audioEnUrl : sermon.audioUrUrl;
  const isThisTrackLoaded = Boolean(track && targetUrl && track.audioUrl === targetUrl);

  // Register inline mount so the sticky bottom dock knows the user is viewing this sermon's page
  useEffect(() => registerInlinePlayer(), [registerInlinePlayer]);

  if (!targetUrl) return null;

  const listenRecord = getListenRecord(sermon.sermonDate);
  const listenCount = listenRecord?.listenCount ?? 0;
  const isJustCompleted = justCompletedSermon?.sermonDate === sermon.sermonDate;

  const displayedCurrent = isThisTrackLoaded ? currentTime : 0;
  const displayedDuration = isThisTrackLoaded ? duration : 0;
  const progressPct =
    displayedDuration > 0
      ? Math.min(100, Math.max(0, (displayedCurrent / displayedDuration) * 100))
      : 0;
  const playingNow = isThisTrackLoaded && isPlaying;
  const bufferingNow = isThisTrackLoaded && isBuffering;
  const showStartOver =
    !isJustCompleted && isThisTrackLoaded && (displayedCurrent >= 5 || resumedFromSeconds !== null);
  const trackPayload = {
    sermonDate: sermon.sermonDate,
    displayDate: sermon.displayDate,
    shortDate: sermon.shortDate,
    title: sermon.title,
    lang,
    audioUrl: targetUrl,
    audioEnUrl: sermon.audioEnUrl,
    audioUrUrl: sermon.audioUrUrl,
    sourceUrl: sermon.sourceUrl,
  };
  const downloadFilename = buildSermonDownloadFilename(trackPayload);

  const handlePlayToggle = () => {
    if (!isThisTrackLoaded) {
      playTrack(trackPayload, { autoPlay: true });
      return;
    }
    togglePlay();
  };

  const handleToggleCaptionsClick = () => {
    if (!isThisTrackLoaded) {
      playTrack(trackPayload, { autoPlay: false });
      setCaptionsOpen(true);
      return;
    }
    toggleCaptions();
  };

  const handleTogglePopoutClick = () => {
    if (!isThisTrackLoaded) {
      playTrack(trackPayload, { autoPlay: false });
    }
    togglePopout();
  };

  const ccActiveForThisTrack = isThisTrackLoaded && captionsOpen;

  return (
    <div
      className="sap-inline"
      role="region"
      aria-label={`Friday Sermon ${lang === 'en' ? 'English' : 'Urdu'} audio player`}
    >
      <div className="sap-inline-head">
        <div className="sap-inline-meta">
          <span className="sap-inline-dot" aria-hidden="true" />
          <span className="sap-inline-label">
            Official Al Islam · {lang === 'en' ? 'English' : 'Urdu'} · {sermon.displayDate}
          </span>
        </div>
        <div className="sap-inline-head-actions">
          {sermon.audioEnUrl && sermon.audioUrUrl && (
            <div className="sap-lang-switch" role="group" aria-label="Sermon audio language">
              <button
                type="button"
                className={`sap-lang-btn${lang === 'en' ? ' sap-lang-btn--active' : ''}`}
                aria-pressed={lang === 'en'}
                onClick={() => onChangeLang('en')}
              >
                English
              </button>
              <button
                type="button"
                className={`sap-lang-btn${lang === 'ur' ? ' sap-lang-btn--active' : ''}`}
                aria-pressed={lang === 'ur'}
                onClick={() => onChangeLang('ur')}
              >
                Urdu
              </button>
            </div>
          )}
          {onHide && (
            <button
              type="button"
              className="sap-icon-btn sap-icon-btn--square"
              aria-label="Close audio player"
              title="Stop & close audio player"
              onClick={() => {
                stopAndClose();
                onHide();
              }}
            >
              <CloseIcon />
            </button>
          )}
        </div>
        {(listenCount > 0 || (isThisTrackLoaded && resumedFromSeconds !== null)) && (
          <div className="sap-inline-badges">
            {listenCount > 0 && (
              <span className="sap-listened-pill" data-testid="inline-listened-pill">
                <AppIcon name="check" size={11} strokeWidth={2.8} />
                <span className="sap-pill-text">{formatSermonListenLabel(listenCount)}</span>
              </span>
            )}
            {isThisTrackLoaded && resumedFromSeconds !== null && (
              <span className="sap-resumed-pill" data-testid="inline-resumed-pill">
                <span className="sap-pill-text">
                  Resumed at {formatSermonTime(resumedFromSeconds)}
                </span>
              </span>
            )}
          </div>
        )}
      </div>

      <div className="sap-transport-row">
        <div className="sap-transport-btns">
          <button
            type="button"
            className="sap-icon-btn"
            aria-label="Rewind 15 seconds"
            onClick={() => skipBy(-15)}
          >
            -15s
          </button>
          <button
            type="button"
            className="sap-play-btn"
            aria-label={playingNow ? 'Pause Friday Sermon' : 'Play Friday Sermon'}
            onClick={handlePlayToggle}
          >
            {bufferingNow ? <SpinnerIcon /> : playingNow ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button
            type="button"
            className="sap-icon-btn"
            aria-label="Forward 15 seconds"
            onClick={() => skipBy(15)}
          >
            +15s
          </button>
        </div>

        <div className="sap-scrubber-wrap">
          <span className="sap-time">{formatSermonTime(displayedCurrent)}</span>
          <input
            type="range"
            className="sap-range"
            aria-label="Seek Friday Sermon audio"
            min={0}
            max={displayedDuration > 0 ? displayedDuration : 100}
            step={1}
            value={displayedDuration > 0 ? Math.min(displayedCurrent, displayedDuration) : 0}
            disabled={displayedDuration <= 0}
            onChange={(e) => seek(Number(e.target.value))}
            style={{
              background: `linear-gradient(to right, var(--accent-primary) ${progressPct}%, var(--border-strong) ${progressPct}%)`,
            }}
          />
          <span className="sap-time">
            {displayedDuration > 0 ? formatSermonTime(displayedDuration) : '--:--'}
          </span>
        </div>
      </div>

      {isThisTrackLoaded && isJustCompleted && justCompletedSermon && (
        <div
          className="sap-completed-banner"
          role="status"
          aria-live="polite"
          data-testid="inline-completed-banner"
        >
          <span className="sap-completed-banner-copy">
            <AppIcon name="check" size={14} strokeWidth={2.6} />
            <span>
              {justCompletedSermon.listenCount > 1
                ? `Finished listening · Listened ${justCompletedSermon.listenCount} times`
                : 'Finished listening · Marked as listened'}
            </span>
          </span>
          <button
            type="button"
            className="sap-icon-btn sap-restart-btn"
            onClick={restartFromBeginning}
          >
            <RestartIcon />
            <span>Listen again</span>
          </button>
        </div>
      )}

      <div className="sap-utility-row">
        <div className="sap-speed-group">
          <span className="sap-speed-label">Speed</span>
          <div className="sap-speed-pills" role="group" aria-label="Playback speed">
            {SERMON_PLAYBACK_RATES.map((rate) => {
              const active = playbackRate === rate;
              return (
                <button
                  key={rate}
                  type="button"
                  className={`sap-speed-btn${active ? ' sap-speed-btn--active' : ''}`}
                  aria-pressed={active}
                  onClick={() => setPlaybackRate(rate)}
                >
                  {rate}×
                </button>
              );
            })}
          </div>
        </div>

        <div className="sap-utility-actions">
          {showStartOver && (
            <button
              type="button"
              className="sap-icon-btn sap-restart-btn"
              aria-label="Start sermon from beginning"
              title="Start from 0:00"
              onClick={restartFromBeginning}
            >
              <RestartIcon />
              <span>Start over</span>
            </button>
          )}
          <button
            type="button"
            className={`sap-icon-btn sap-cc-btn${ccActiveForThisTrack ? ' sap-cc-btn--active' : ''}`}
            aria-label={ccActiveForThisTrack ? 'Hide English captions' : 'Show English captions'}
            aria-pressed={ccActiveForThisTrack}
            title="Toggle synced English captions (MTA Official)"
            data-testid="inline-cc-btn"
            onClick={handleToggleCaptionsClick}
          >
            CC
          </button>
          {isPopoutSupported && (
            <button
              type="button"
              className={`sap-icon-btn sap-desktop-only sap-popout-btn${isPopoutOpen ? ' sap-popout-btn--active' : ''}`}
              aria-label={isPopoutOpen ? 'Close pop-out mini-player' : 'Pop out floating mini-player'}
              aria-pressed={isPopoutOpen}
              title={isPopoutOpen ? 'Close pop-out mini-player' : 'Pop out mini-player'}
              data-testid="inline-popout-btn"
              onClick={handleTogglePopoutClick}
            >
              <PopoutIcon />
              <span>{isPopoutOpen ? 'Popped out' : 'Pop out'}</span>
            </button>
          )}
          <button
            type="button"
            className="sap-icon-btn sap-icon-btn--square"
            aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
            aria-pressed={isMuted}
            title={isMuted ? 'Unmute' : 'Mute'}
            onClick={toggleMute}
          >
            <VolumeIcon muted={isMuted} />
          </button>
          <a
            href={targetUrl}
            download={downloadFilename}
            target="_blank"
            rel="noopener noreferrer"
            className="sap-download-link"
          >
            <DownloadIcon />
            <span>Download MP3</span>
          </a>
        </div>
      </div>

      {ccActiveForThisTrack && <SermonCaptionsPanel variant="inline" />}

      {(isThisTrackLoaded && error) && (
        <div className="sap-error-banner" role="alert">
          {error}
        </div>
      )}
      {popoutError && (
        <div className="sap-error-banner" role="alert">
          {popoutError}
        </div>
      )}
    </div>
  );
}

function ChevronUpDownIcon({ expanded }: { expanded: boolean }) {
  return <ChevronIcon direction={expanded ? 'down' : 'up'} size={14} />;
}

export interface StickySermonPlayerBarProps {
  onOpenSermonView: () => void;
}

export function StickySermonPlayerBar({ onOpenSermonView }: StickySermonPlayerBarProps) {
  const {
    track,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    playbackRate,
    isMuted,
    isInlineVisible,
    getListenRecord,
    justCompletedSermon,
    togglePlay,
    seek,
    skipBy,
    restartFromBeginning,
    setPlaybackRate,
    cyclePlaybackRate,
    switchLanguage,
    toggleMute,
    stopAndClose,
    captionsOpen,
    toggleCaptions,
    isPopoutOpen,
    isPopoutSupported,
    togglePopout,
  } = useSermonAudio();

  const [isExpanded, setIsExpanded] = useState<boolean>(false);

  // Collapse expanded drawer automatically when the dock closes
  useEffect(() => {
    if (!track) {
      setIsExpanded(false);
    }
  }, [track]);

  useEffect(() => {
    if (!isExpanded) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsExpanded(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isExpanded]);

  // Surface the sticky bottom dock whenever a track is active, including on the Friday Sermon page
  if (!track) {
    return null;
  }

  const listenRecord = getListenRecord(track.sermonDate);
  const listenCount = listenRecord?.listenCount ?? 0;
  const isJustCompleted = justCompletedSermon?.sermonDate === track.sermonDate;

  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const downloadFilename = buildSermonDownloadFilename(track);
  const canSwitchLang = Boolean(track.audioEnUrl && track.audioUrUrl);

  const isCompactViewport = () =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(max-width: 860px)').matches;

  const handleTrackInfoClick = () => {
    if (isCompactViewport()) {
      setIsExpanded((prev) => !prev);
      return;
    }
    setIsExpanded(false);
    if (isInlineVisible) {
      if (typeof document !== 'undefined') {
        document.querySelector('.sap-inline')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }
    onOpenSermonView();
  };

  const handleSpeedPillClick = () => {
    if (isCompactViewport()) {
      setIsExpanded((prev) => !prev);
      return;
    }
    cyclePlaybackRate();
  };

  const handleReturnToSermonPage = () => {
    setIsExpanded(false);
    onOpenSermonView();
  };

  return (
    <>
      {isExpanded && (
        <div
          className="sap-dock-scrim no-print"
          aria-hidden="true"
          onClick={() => setIsExpanded(false)}
        />
      )}
      <aside
        className={`sap-dock no-print${isExpanded ? ' sap-dock--expanded' : ''}`}
        aria-label="Now playing Friday Sermon"
        data-testid="sticky-sermon-dock"
      >
        {isExpanded && (
          <div
            className="sap-dock-sheet"
            role="region"
            aria-label="Expanded Friday Sermon audio controls"
            data-testid="sticky-sermon-expanded"
          >
            <div className="sap-dock-sheet-head">
              <div className="sap-dock-sheet-meta">
                <div className="sap-dock-sheet-kicker-row">
                  <span className="section-kicker">
                    Friday Sermon · {track.displayDate}
                  </span>
                  {listenCount > 0 && (
                    <span className="sap-listened-pill">
                      <AppIcon name="check" size={11} strokeWidth={2.8} />
                      <span className="sap-pill-text">{formatSermonListenLabel(listenCount)}</span>
                    </span>
                  )}
                </div>
                <strong className="sap-dock-sheet-title">
                  <HonorificText text={track.title} />
                </strong>
              </div>
              <button
                type="button"
                className="sap-icon-btn sap-icon-btn--square"
                aria-label="Collapse audio controls"
                title="Collapse"
                onClick={() => setIsExpanded(false)}
              >
                <ChevronUpDownIcon expanded />
              </button>
            </div>

            <div className="sap-scrubber-wrap">
              <span className="sap-time">{formatSermonTime(currentTime)}</span>
              <input
                type="range"
                className="sap-range"
                aria-label="Seek Friday Sermon audio"
                min={0}
                max={duration > 0 ? duration : 100}
                step={1}
                value={duration > 0 ? Math.min(currentTime, duration) : 0}
                disabled={duration <= 0}
                onChange={(e) => seek(Number(e.target.value))}
                style={{
                  background: `linear-gradient(to right, var(--accent-primary) ${progressPct}%, var(--border-strong) ${progressPct}%)`,
                }}
              />
              <span className="sap-time">
                {duration > 0 ? formatSermonTime(duration) : '--:--'}
              </span>
            </div>

            <div className="sap-dock-sheet-transport">
              {currentTime >= 5 && (
                <button
                  type="button"
                  className="sap-icon-btn sap-restart-btn"
                  aria-label="Start sermon from beginning"
                  onClick={restartFromBeginning}
                >
                  <RestartIcon />
                  <span>Start over</span>
                </button>
              )}
              <button
                type="button"
                className="sap-icon-btn"
                aria-label="Rewind 15 seconds"
                onClick={() => skipBy(-15)}
              >
                -15s
              </button>
              <button
                type="button"
                className="sap-play-btn"
                aria-label={isPlaying ? 'Pause Friday Sermon' : 'Play Friday Sermon'}
                onClick={togglePlay}
              >
                {isBuffering ? <SpinnerIcon /> : isPlaying ? <PauseIcon /> : <PlayIcon />}
              </button>
              <button
                type="button"
                className="sap-icon-btn"
                aria-label="Forward 15 seconds"
                onClick={() => skipBy(15)}
              >
                +15s
              </button>
              <button
                type="button"
                className="sap-icon-btn sap-icon-btn--square"
                aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                aria-pressed={isMuted}
                title={isMuted ? 'Unmute' : 'Mute'}
                onClick={toggleMute}
              >
                <VolumeIcon muted={isMuted} />
              </button>
            </div>

            <div className="sap-dock-sheet-options">
              <div className="sap-speed-group">
                <span className="sap-speed-label">Speed</span>
                <div className="sap-speed-pills" role="group" aria-label="Playback speed">
                  {SERMON_PLAYBACK_RATES.map((rate) => {
                    const active = playbackRate === rate;
                    return (
                      <button
                        key={rate}
                        type="button"
                        className={`sap-speed-btn${active ? ' sap-speed-btn--active' : ''}`}
                        aria-pressed={active}
                        onClick={() => setPlaybackRate(rate)}
                      >
                        {rate}×
                      </button>
                    );
                  })}
                </div>
              </div>

              {canSwitchLang && (
                <div className="sap-lang-switch" role="group" aria-label="Sermon audio language">
                  <button
                    type="button"
                    className={`sap-lang-btn${track.lang === 'en' ? ' sap-lang-btn--active' : ''}`}
                    aria-pressed={track.lang === 'en'}
                    onClick={() => switchLanguage('en')}
                  >
                    English
                  </button>
                  <button
                    type="button"
                    className={`sap-lang-btn${track.lang === 'ur' ? ' sap-lang-btn--active' : ''}`}
                    aria-pressed={track.lang === 'ur'}
                    onClick={() => switchLanguage('ur')}
                  >
                    Urdu
                  </button>
                </div>
              )}
            </div>

            <div className="sap-dock-sheet-footer">
              <div className="sap-dock-sheet-footer-left">
                <a
                  href={track.audioUrl}
                  download={downloadFilename}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sap-download-link"
                >
                  <DownloadIcon />
                  <span>Download MP3</span>
                </a>
                <button
                  type="button"
                  className={`sap-icon-btn sap-cc-btn${captionsOpen ? ' sap-cc-btn--active' : ''}`}
                  aria-label={captionsOpen ? 'Hide English captions' : 'Show English captions'}
                  aria-pressed={captionsOpen}
                  title="Toggle English captions"
                  onClick={() => {
                    setIsExpanded(false);
                    toggleCaptions();
                  }}
                >
                  CC
                </button>
              </div>
              {!isInlineVisible && (
                <button
                  type="button"
                  className="btn btn-primary sap-dock-return-btn"
                  onClick={handleReturnToSermonPage}
                >
                  <span>Return to Friday Sermon</span>
                </button>
              )}
            </div>
          </div>
        )}

        <div className="sap-dock-hairline" aria-hidden="true">
          <div className="sap-dock-hairline-fill" style={{ width: `${progressPct}%` }} />
        </div>

        <div className="sap-dock-inner">
          <button
            type="button"
            className="sap-dock-track-btn"
            aria-expanded={isExpanded}
            onClick={handleTrackInfoClick}
            title={isExpanded ? 'Collapse player controls' : 'Expand controls or open Friday Sermon'}
          >
            <img
              className="sap-dock-thumb"
              src={'/art/friday-sermon-mubarak.webp'}
              alt=""
              loading="eager"
            />
            <span className="sap-dock-track-copy">
              <span className="sap-dock-track-title">
                <HonorificText text={track.title} />
              </span>
              {isJustCompleted ? (
                <span className="sap-dock-track-sub sap-dock-track-sub--completed">
                  Finished · {formatSermonListenLabel(listenCount)}
                </span>
              ) : (
                <span className="sap-dock-track-sub">
                  Friday Sermon · {track.shortDate} · {track.lang === 'en' ? 'English' : 'Urdu'}
                  {listenCount > 0 ? ` · ${formatSermonListenLabel(listenCount, true)}` : ''}
                </span>
              )}
            </span>
          </button>

          <div className="sap-dock-center">
            <div className="sap-transport-btns">
              <button
                type="button"
                className="sap-icon-btn sap-dock-hide-xs"
                aria-label="Rewind 15 seconds"
                onClick={() => skipBy(-15)}
              >
                -15s
              </button>
              <button
                type="button"
                className="sap-play-btn sap-play-btn--sm"
                aria-label={isPlaying ? 'Pause Friday Sermon' : 'Play Friday Sermon'}
                onClick={togglePlay}
              >
                {isBuffering ? (
                  <SpinnerIcon size={16} />
                ) : isPlaying ? (
                  <PauseIcon size={16} />
                ) : (
                  <PlayIcon size={16} />
                )}
              </button>
              <button
                type="button"
                className="sap-icon-btn sap-dock-hide-xs"
                aria-label="Forward 15 seconds"
                onClick={() => skipBy(15)}
              >
                +15s
              </button>
            </div>

            <div className="sap-scrubber-wrap">
              <span className="sap-time">{formatSermonTime(currentTime)}</span>
              <input
                type="range"
                className="sap-range"
                aria-label="Seek Friday Sermon audio"
                min={0}
                max={duration > 0 ? duration : 100}
                step={1}
                value={duration > 0 ? Math.min(currentTime, duration) : 0}
                disabled={duration <= 0}
                onChange={(e) => seek(Number(e.target.value))}
                style={{
                  background: `linear-gradient(to right, var(--accent-primary) ${progressPct}%, var(--border-strong) ${progressPct}%)`,
                }}
              />
              <span className="sap-time">
                {duration > 0 ? formatSermonTime(duration) : '--:--'}
              </span>
            </div>
          </div>

          <div className="sap-dock-controls">
            <button
              type="button"
              className="sap-play-btn sap-play-btn--sm sap-dock-mobile-play"
              aria-label={isPlaying ? 'Pause Friday Sermon' : 'Play Friday Sermon'}
              onClick={togglePlay}
            >
              {isBuffering ? (
                <SpinnerIcon size={15} />
              ) : isPlaying ? (
                <PauseIcon size={15} />
              ) : (
                <PlayIcon size={15} />
              )}
            </button>
            {currentTime >= 5 && (
              <button
                type="button"
                className="sap-icon-btn sap-icon-btn--square sap-dock-hide-xs"
                aria-label="Start sermon from beginning"
                title="Start from 0:00"
                onClick={restartFromBeginning}
              >
                <RestartIcon />
              </button>
            )}
            {canSwitchLang && (
              <button
                type="button"
                className="sap-icon-btn sap-dock-hide-xs"
                aria-label={`Switch audio to ${track.lang === 'en' ? 'Urdu' : 'English'}`}
                title={`Switch to ${track.lang === 'en' ? 'Urdu' : 'English'}`}
                onClick={() => switchLanguage(track.lang === 'en' ? 'ur' : 'en')}
              >
                {track.lang === 'en' ? 'EN' : 'UR'}
              </button>
            )}
            <button
              type="button"
              className={`sap-icon-btn sap-cc-btn sap-dock-hide-xs${captionsOpen ? ' sap-cc-btn--active' : ''}`}
              aria-label={captionsOpen ? 'Hide English captions' : 'Show English captions'}
              aria-pressed={captionsOpen}
              title="Toggle synced English captions (MTA Official)"
              data-testid="dock-cc-btn"
              onClick={toggleCaptions}
            >
              CC
            </button>
            {isPopoutSupported && (
              <button
                type="button"
                className={`sap-icon-btn sap-icon-btn--square sap-desktop-only${isPopoutOpen ? ' sap-popout-btn--active' : ''}`}
                aria-label={isPopoutOpen ? 'Close pop-out mini-player' : 'Pop out floating mini-player'}
                aria-pressed={isPopoutOpen}
                title={isPopoutOpen ? 'Close pop-out mini-player' : 'Pop out mini-player'}
                data-testid="dock-popout-btn"
                onClick={togglePopout}
              >
                <PopoutIcon />
              </button>
            )}
            <button
              type="button"
              className="sap-icon-btn"
              aria-label={`Playback speed ${playbackRate}x, ${isExpanded ? 'collapse' : 'adjust speed'}`}
              aria-expanded={isExpanded}
              title="Playback speed"
              onClick={handleSpeedPillClick}
            >
              {playbackRate}×
            </button>
            <button
              type="button"
              className="sap-icon-btn sap-icon-btn--square sap-dock-expand-btn"
              aria-label={isExpanded ? 'Collapse audio controls' : 'Expand audio controls'}
              aria-expanded={isExpanded}
              title={isExpanded ? 'Collapse controls' : 'More controls'}
              onClick={() => setIsExpanded((prev) => !prev)}
            >
              <ChevronUpDownIcon expanded={isExpanded} />
            </button>
            <a
              href={track.audioUrl}
              download={downloadFilename}
              target="_blank"
              rel="noopener noreferrer"
              className="sap-icon-btn sap-icon-btn--square sap-dock-hide-mobile"
              aria-label="Download Friday Sermon MP3"
              title="Download MP3"
            >
              <DownloadIcon />
            </a>
            <button
              type="button"
              className="sap-icon-btn sap-icon-btn--square sap-dock-hide-xs"
              aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
              aria-pressed={isMuted}
              title={isMuted ? 'Unmute' : 'Mute'}
              onClick={toggleMute}
            >
              <VolumeIcon muted={isMuted} />
            </button>
            <button
              type="button"
              className="sap-icon-btn sap-icon-btn--square"
              aria-label="Stop and close audio bar"
              title="Stop & close"
              onClick={stopAndClose}
            >
              <CloseIcon />
            </button>
          </div>
        </div>
      </aside>
      {captionsOpen && !isInlineVisible && !isPopoutOpen && (
        <SermonCaptionsPanel variant="dock-popover" />
      )}
      <SermonPopoutPlayer />
    </>
  );
}
