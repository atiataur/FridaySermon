// src/components/SermonPopoutPlayer.tsx — Desktop Pop-Out Floating Mini-Player
// Portals into an OS-level Document Picture-in-Picture window (or popup fallback)
// so families can control playback and follow synced English captions while in another app.

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  formatSermonListenLabel,
  formatSermonTime,
  useSermonAudio,
} from '../context/SermonAudioContext';
import { HonorificText } from './HonorificText';
import { SermonCaptionsPanel } from './SermonCaptionsPanel';
import { AppIcon } from './ui';

export function SermonPopoutPlayer() {
  const {
    track,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    playbackRate,
    isMuted,
    captionsOpen,
    popoutMode,
    popoutWindow,
    popoutContainer,
    getListenRecord,
    justCompletedSermon,
    togglePlay,
    seek,
    skipBy,
    restartFromBeginning,
    cyclePlaybackRate,
    switchLanguage,
    toggleMute,
    toggleCaptions,
    expandPopoutForCaptions,
    closePopout,
  } = useSermonAudio();

  const triedExpandAtShortRef = useRef<boolean>(false);

  useEffect(() => {
    triedExpandAtShortRef.current = false;
  }, [captionsOpen]);

  useEffect(() => {
    if (!popoutWindow) return undefined;
    const handleResize = () => {
      if (popoutWindow.innerHeight > 270) {
        triedExpandAtShortRef.current = false;
      }
    };
    try {
      popoutWindow.addEventListener('resize', handleResize);
    } catch {
      return undefined;
    }
    return () => {
      try {
        popoutWindow.removeEventListener('resize', handleResize);
      } catch {
        // Ignore detached window cleanup errors
      }
    };
  }, [popoutWindow]);

  if (!popoutContainer || !track) {
    return null;
  }

  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const canSwitchLang = Boolean(track.audioEnUrl && track.audioUrUrl);
  const listenCount = getListenRecord(track.sermonDate)?.listenCount ?? 0;
  const isJustCompleted = justCompletedSermon?.sermonDate === track.sermonDate;
  const modeClass = popoutMode === 'document-pip' ? ' sap-popout-root--pip' : ' sap-popout-root--popup';

  const handleFocusMainTab = () => {
    try {
      window.focus();
    } catch {
      // Ignore browser focus restrictions
    }
  };

  const handlePopoutCaptionsClick = () => {
    if (
      captionsOpen &&
      popoutWindow &&
      popoutWindow.innerHeight > 0 &&
      popoutWindow.innerHeight <= 270 &&
      !triedExpandAtShortRef.current
    ) {
      triedExpandAtShortRef.current = true;
      expandPopoutForCaptions();
      return;
    }
    triedExpandAtShortRef.current = false;
    toggleCaptions();
  };

  return createPortal(
    <div
      className={`sap-popout-root${captionsOpen ? ' sap-popout-root--captions' : ''}${modeClass}`}
      role="region"
      aria-label="Friday Sermon mini-player"
    >
      <div className="sap-popout-header">
        <img
          className="sap-popout-thumb"
          src={'/art/friday-sermon-mubarak.webp'}
          alt=""
        />
        <div className="sap-popout-meta">
          <div className="sap-popout-title">
            <HonorificText text={track.title} />
          </div>
          {isJustCompleted ? (
            <div className="sap-popout-sub sap-popout-sub--completed">
              Finished · {formatSermonListenLabel(listenCount)}
            </div>
          ) : (
            <div className="sap-popout-sub">
              <span className="sap-popout-sub-prefix">Friday Sermon · </span>
              {track.shortDate} · {track.lang === 'en' ? 'English' : 'Urdu'}
              {listenCount > 0 ? ` · ${formatSermonListenLabel(listenCount, true)}` : ''}
            </div>
          )}
        </div>
        {popoutMode !== 'document-pip' && (
          <div className="sap-popout-head-actions">
            <button
              type="button"
              className="sap-icon-btn sap-icon-btn--square sap-popout-return-btn"
              aria-label="Return to app tab"
              title="Return to tab"
              onClick={handleFocusMainTab}
            >
              <AppIcon name="external-link" size={14} strokeWidth={2.1} />
            </button>
            <button
              type="button"
              className="sap-icon-btn sap-icon-btn--square"
              aria-label="Close pop-out player"
              title="Close pop-out"
              onClick={closePopout}
            >
              <AppIcon name="close" size={14} strokeWidth={2.3} />
            </button>
          </div>
        )}
      </div>

      <div className="sap-scrubber-wrap sap-popout-scrubber">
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

      <div className="sap-popout-controls">
        <div className="sap-transport-btns sap-popout-transport">
          <button
            type="button"
            className="sap-icon-btn sap-popout-skip-back"
            aria-label="Rewind 15 seconds"
            onClick={() => skipBy(-15)}
          >
            -15s
          </button>
          <button
            type="button"
            className="sap-play-btn sap-play-btn--sm sap-popout-play"
            aria-label={isPlaying ? 'Pause Friday Sermon' : 'Play Friday Sermon'}
            onClick={togglePlay}
          >
            {isBuffering ? (
              <AppIcon name="spinner" size={16} strokeWidth={2.5} className="sap-spin" />
            ) : isPlaying ? (
              <AppIcon name="pause" size={16} />
            ) : (
              <AppIcon name="play" size={16} />
            )}
          </button>
          <button
            type="button"
            className="sap-icon-btn sap-popout-skip-fwd"
            aria-label="Forward 15 seconds"
            onClick={() => skipBy(15)}
          >
            +15s
          </button>
        </div>

        <div className="sap-popout-right-controls">
          {currentTime >= 5 && (
            <button
              type="button"
              className="sap-icon-btn sap-icon-btn--square sap-popout-restart"
              aria-label="Start sermon from beginning"
              title="Start from 0:00"
              onClick={restartFromBeginning}
            >
              <AppIcon name="restart" size={14} strokeWidth={2.2} />
            </button>
          )}
          {canSwitchLang && (
            <button
              type="button"
              className="sap-icon-btn sap-popout-lang"
              aria-label={`Switch audio to ${track.lang === 'en' ? 'Urdu' : 'English'}`}
              title={`Switch to ${track.lang === 'en' ? 'Urdu' : 'English'}`}
              onClick={() => switchLanguage(track.lang === 'en' ? 'ur' : 'en')}
            >
              {track.lang === 'en' ? 'EN' : 'UR'}
            </button>
          )}
          <button
            type="button"
            className="sap-icon-btn sap-popout-speed"
            aria-label={`Playback speed ${playbackRate}x`}
            title="Cycle playback speed"
            onClick={cyclePlaybackRate}
          >
            {playbackRate}×
          </button>
          <button
            type="button"
            className={`sap-icon-btn sap-cc-btn sap-popout-cc${captionsOpen ? ' sap-cc-btn--active' : ''}`}
            aria-label={captionsOpen ? 'Hide English captions' : 'Show English captions'}
            aria-pressed={captionsOpen}
            title="Toggle English captions"
            onClick={handlePopoutCaptionsClick}
          >
            CC
          </button>
          <button
            type="button"
            className="sap-icon-btn sap-icon-btn--square sap-popout-mute"
            aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
            aria-pressed={isMuted}
            title={isMuted ? 'Unmute' : 'Mute'}
            onClick={toggleMute}
          >
            <AppIcon name={isMuted ? 'volume-muted' : 'volume'} size={15} strokeWidth={2.1} />
          </button>
        </div>
      </div>

      {captionsOpen && <SermonCaptionsPanel variant="popout" />}

      <div className="sap-popout-hairline" aria-hidden="true">
        <div className="sap-popout-hairline-fill" style={{ width: `${progressPct}%` }} />
      </div>
    </div>,
    popoutContainer
  );
}

export default SermonPopoutPlayer;
