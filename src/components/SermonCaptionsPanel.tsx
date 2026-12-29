// src/components/SermonCaptionsPanel.tsx — Spotify-Style Synced English Captions Panel
// Displays official MTA International English WebVTT captions with clickable seek lines,
// smooth container-only auto-scroll, manual-scroll pause + "Follow live" pill, and sync nudge.

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatSermonTime,
  useSermonAudio,
} from '../context/SermonAudioContext';
import { AppIcon, HonorificText } from './ui';

export interface SermonCaptionsPanelProps {
  variant: 'inline' | 'dock-popover' | 'popout';
  onClose?: () => void;
}

export function SermonCaptionsPanel({ variant, onClose }: SermonCaptionsPanelProps) {
  const {
    track,
    syncedCues,
    activeCueIndex,
    captionsStatus,
    captionsData,
    captionOffsetAdjustment,
    nudgeCaptionOffset,
    resetCaptionOffset,
    seek,
    setCaptionsOpen,
  } = useSermonAudio();

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activeCueBtnRef = useRef<HTMLButtonElement | null>(null);
  const userPausedAutoRef = useRef<boolean>(false);
  const pauseTimerRef = useRef<number | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const scrollRafWinRef = useRef<Window | null>(null);
  const [showFollowLive, setShowFollowLive] = useState<boolean>(false);

  const cancelScrollAnimation = useCallback(() => {
    if (scrollRafRef.current !== null) {
      const rafWin = scrollRafWinRef.current ?? window;
      try {
        rafWin.cancelAnimationFrame(scrollRafRef.current);
      } catch {
        // Ignore detached window cleanup errors
      }
      scrollRafRef.current = null;
      scrollRafWinRef.current = null;
    }
  }, []);

  const handleClose = useCallback(() => {
    if (onClose) {
      onClose();
    } else {
      setCaptionsOpen(false);
    }
  }, [onClose, setCaptionsOpen]);

  useEffect(() => {
    return () => {
      cancelScrollAnimation();
      if (pauseTimerRef.current !== null) {
        window.clearTimeout(pauseTimerRef.current);
      }
    };
  }, [cancelScrollAnimation]);

  const markUserScrolling = useCallback(() => {
    cancelScrollAnimation();
    userPausedAutoRef.current = true;
    setShowFollowLive(true);
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
    }
    pauseTimerRef.current = window.setTimeout(() => {
      userPausedAutoRef.current = false;
      setShowFollowLive(false);
      pauseTimerRef.current = null;
    }, 4500);
  }, [cancelScrollAnimation]);

  const scrollToActiveCue = useCallback(
    (behavior: 'smooth' | 'auto') => {
      const container = scrollContainerRef.current;
      const btn = activeCueBtnRef.current;
      if (!container || !btn) return;
      const containerRect = container.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      const offsetInContainer = btnRect.top - containerRect.top + container.scrollTop;
      const rawTarget = offsetInContainer - container.clientHeight * 0.36 + btn.offsetHeight * 0.5;
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      const targetTop = Math.min(maxScroll, Math.max(0, rawTarget));

      cancelScrollAnimation();

      const prefersReduced =
        (typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches) ||
        (typeof document !== 'undefined' && document.documentElement.dataset.calm === 'true');

      if (behavior === 'auto' || prefersReduced) {
        container.scrollTop = targetTop;
        return;
      }

      const startTop = container.scrollTop;
      const delta = targetTop - startTop;
      if (Math.abs(delta) < 3) {
        return;
      }

      const rafWin = container.ownerDocument?.defaultView ?? window;
      if (typeof rafWin.requestAnimationFrame !== 'function') {
        container.scrollTop = targetTop;
        return;
      }

      const durationMs = 520;
      let startTs: number | null = null;
      scrollRafWinRef.current = rafWin;

      const step = (ts: number) => {
        if (startTs === null) startTs = ts;
        const elapsed = ts - startTs;
        const progress = Math.min(1, elapsed / durationMs);
        const eased = 1 - Math.pow(1 - progress, 3);
        container.scrollTop = startTop + delta * eased;
        if (progress < 1) {
          scrollRafRef.current = rafWin.requestAnimationFrame(step);
        } else {
          scrollRafRef.current = null;
          scrollRafWinRef.current = null;
        }
      };

      scrollRafRef.current = rafWin.requestAnimationFrame(step);
    },
    [cancelScrollAnimation]
  );

  useEffect(() => {
    if (activeCueIndex < 0 || captionsStatus !== 'ready' || userPausedAutoRef.current) {
      return;
    }
    scrollToActiveCue('smooth');
  }, [activeCueIndex, captionsStatus, scrollToActiveCue]);

  const activeCueIndexRef = useRef<number>(activeCueIndex);
  activeCueIndexRef.current = activeCueIndex;
  const captionsStatusRef = useRef(captionsStatus);
  captionsStatusRef.current = captionsStatus;

  useEffect(() => {
    if (typeof ResizeObserver !== 'function') return undefined;
    const container = scrollContainerRef.current;
    if (!container) return undefined;
    const ro = new ResizeObserver(() => {
      if (
        activeCueIndexRef.current >= 0 &&
        captionsStatusRef.current === 'ready' &&
        !userPausedAutoRef.current
      ) {
        scrollToActiveCue('auto');
      }
    });
    ro.observe(container);
    return () => {
      ro.disconnect();
    };
  }, [captionsStatus, scrollToActiveCue]);

  const handleFollowLiveClick = () => {
    userPausedAutoRef.current = false;
    setShowFollowLive(false);
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    scrollToActiveCue('smooth');
  };

  const badgeLabel =
    captionsStatus === 'ready'
      ? 'MTA Official'
      : captionsStatus === 'loading'
        ? 'Checking…'
        : captionsStatus === 'pending'
          ? 'Pending'
          : 'Captions';

  return (
    <section
      className={`sap-captions-panel sap-captions-panel--${variant}`}
      aria-label="English Friday Sermon captions"
      data-testid={`sermon-captions-${variant}`}
    >
      <div className="sap-captions-head">
        <div className="sap-captions-head-left">
          <span className="sap-captions-title">
            <span className="sap-captions-title-lang">English </span>Captions
          </span>
          <span
            className={`sap-captions-badge${
              captionsStatus === 'ready' ? ' sap-captions-badge--ready' : ''
            }`}
            title={
              captionsStatus === 'ready'
                ? 'Official MTA English captions, auto-synced to Al Islam audio'
                : undefined
            }
          >
            {badgeLabel}
          </span>
        </div>

        <div className="sap-captions-head-right">
          {captionsStatus === 'ready' && (
            <div className="sap-sync-controls" role="group" aria-label="Adjust caption timing">
              {captionOffsetAdjustment !== 0 && (
                <button
                  type="button"
                  className="sap-sync-chip"
                  title={`Reset caption timing offset (${
                    captionOffsetAdjustment > 0
                      ? `+${captionOffsetAdjustment}s`
                      : `${captionOffsetAdjustment}s`
                  })`}
                  aria-label={`Reset caption timing offset (${
                    captionOffsetAdjustment > 0
                      ? `+${captionOffsetAdjustment}s`
                      : `${captionOffsetAdjustment}s`
                  })`}
                  onClick={resetCaptionOffset}
                >
                  <span className="sap-sync-offset-val">
                    {captionOffsetAdjustment > 0
                      ? `+${captionOffsetAdjustment}s `
                      : `${captionOffsetAdjustment}s `}
                  </span>
                  <span className="sap-sync-reset-label">Reset</span>
                </button>
              )}
              <button
                type="button"
                className="sap-sync-btn"
                title="Show captions 1 second earlier"
                aria-label="Shift captions 1 second earlier"
                onClick={() => nudgeCaptionOffset(-1)}
              >
                -1s
              </button>
              <button
                type="button"
                className="sap-sync-btn"
                title="Show captions 1 second later"
                aria-label="Shift captions 1 second later"
                onClick={() => nudgeCaptionOffset(1)}
              >
                +1s
              </button>
            </div>
          )}
          <button
            type="button"
            className="sap-icon-btn sap-icon-btn--square sap-captions-close-btn"
            aria-label="Hide English captions"
            title="Hide captions"
            onClick={handleClose}
          >
            <AppIcon name="close" size={14} strokeWidth={2.3} />
          </button>
        </div>
      </div>

      {captionsStatus === 'loading' ? (
        <div className="sap-captions-state" role="status" aria-live="polite">
          Loading official MTA English captions…
        </div>
      ) : captionsStatus === 'pending' ? (
        <div className="sap-captions-state" role="status" aria-live="polite">
          <strong>Captions arriving soon</strong>
          <span>
            {captionsData?.message ||
              'Official English captions usually arrive a few days after Friday — we check automatically every few hours.'}
          </span>
          <span className="sap-captions-hint">
            Recent previous weeks already include synced English captions.
          </span>
        </div>
      ) : captionsStatus === 'unavailable' || syncedCues.length === 0 ? (
        <div className="sap-captions-state">
          <strong>Captions unavailable for this recording</strong>
          <span>
            {captionsData?.message ||
              'Official English captions are not published for this sermon date.'}
          </span>
          {track?.sourceUrl && (
            <a
              href={track.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="sap-captions-source-link"
            >
              Read synopsis on Al Islam ↗
            </a>
          )}
        </div>
      ) : (
        <div className="sap-captions-scroll-wrap">
          <div
            ref={scrollContainerRef}
            className="sap-captions-scroll"
            onWheel={markUserScrolling}
            onTouchStart={markUserScrolling}
          >
            <div className="sap-captions-list" role="list">
              {syncedCues.map((cue, idx) => {
                const isActive = idx === activeCueIndex;
                const isPast = activeCueIndex >= 0 && idx < activeCueIndex;
                return (
                  <button
                    key={cue.id}
                    ref={isActive ? activeCueBtnRef : undefined}
                    type="button"
                    role="listitem"
                    className={`sap-caption-line${
                      isActive
                        ? ' sap-caption-line--active'
                        : isPast
                          ? ' sap-caption-line--past'
                          : ' sap-caption-line--upcoming'
                    }`}
                    aria-current={isActive ? 'true' : undefined}
                    title={`Jump to ${formatSermonTime(cue.start)}`}
                    onClick={() => {
                      userPausedAutoRef.current = false;
                      setShowFollowLive(false);
                      seek(cue.start);
                    }}
                  >
                    <span className="sap-caption-time">{formatSermonTime(cue.start)}</span>
                    <span className="sap-caption-text">
                      <HonorificText text={cue.text} />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {showFollowLive && activeCueIndex >= 0 && (
            <button
              type="button"
              className="sap-follow-live-btn"
              onClick={handleFollowLiveClick}
            >
              Follow live
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export default SermonCaptionsPanel;
