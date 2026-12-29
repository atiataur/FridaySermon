import { useEffect, useMemo, useState } from 'react';
import {
  buildLiveSermonQuizSet,
  type FridaySermonQuizSet,
  type KidsSermonEpisode,
  type LiveFridaySermonData,
} from '../services/fridaySermonService';
import { LANDMARK_SERMON_QUIZZES } from '../data/landmarkQuizzes';
import { useProfiles } from '../context/ProfileContext';
import { AppIcon, ChevronIcon, HonorificText } from './ui';

export interface KidsFamilySectionProps {
  activeSermon: LiveFridaySermonData | null;
  latestSermon: LiveFridaySermonData | null;
  kidsEpisodes: readonly KidsSermonEpisode[];
  kidsBrandUrl: string;
  kidsLoading: boolean;
}

const LETTERS = ['A', 'B', 'C', 'D'];

export function KidsFamilySection({
  activeSermon,
  latestSermon,
  kidsEpisodes,
  kidsBrandUrl,
  kidsLoading,
}: KidsFamilySectionProps) {
  const { activeProfile, recordQuizCompletion } = useProfiles();
  const quizSets = useMemo<readonly FridaySermonQuizSet[]>(() => {
    const list: FridaySermonQuizSet[] = [];
    if (latestSermon && latestSermon.questions.length > 0) {
      list.push(buildLiveSermonQuizSet(latestSermon));
    }
    return [...list, ...LANDMARK_SERMON_QUIZZES];
  }, [latestSermon]);

  const [selectedQuizId, setSelectedQuizId] = useState<string>(
    () => quizSets[0]?.id ?? LANDMARK_SERMON_QUIZZES[0]!.id
  );
  const [questionIndex, setQuestionIndex] = useState<number>(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [hadWrongAttempt, setHadWrongAttempt] = useState<boolean>(false);
  const [firstTryCorrect, setFirstTryCorrect] = useState<number>(0);
  const [quizFinished, setQuizFinished] = useState<boolean>(false);
  const [fs4kidsOpen, setFs4kidsOpen] = useState<boolean>(false);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});

  // Default to the live weekly quiz once it loads
  useEffect(() => {
    if (latestSermon && selectedQuizId === LANDMARK_SERMON_QUIZZES[0]!.id) {
      const liveId = buildLiveSermonQuizSet(latestSermon).id;
      setSelectedQuizId(liveId);
      setQuestionIndex(0);
      setSelectedOption(null);
      setHadWrongAttempt(false);
      setFirstTryCorrect(0);
      setQuizFinished(false);
    }
  }, [latestSermon]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reset transient quiz attempt state when switching family profiles
  useEffect(() => {
    setQuestionIndex(0);
    setSelectedOption(null);
    setHadWrongAttempt(false);
    setFirstTryCorrect(0);
    setQuizFinished(false);
  }, [activeProfile.id]);

  const activeQuizSet =
    quizSets.find((q) => q.id === selectedQuizId) ?? quizSets[0] ?? LANDMARK_SERMON_QUIZZES[0]!;
  const safeIndex = Math.min(
    Math.max(0, questionIndex),
    Math.max(0, activeQuizSet.questions.length - 1)
  );
  const currentQuestion = activeQuizSet.questions[safeIndex] ?? activeQuizSet.questions[0]!;
  const totalQuestions = activeQuizSet.questions.length;
  const isCorrect = selectedOption === currentQuestion.correctIndex;
  const isWrong = selectedOption !== null && !isCorrect;
  const activeQuizHistory = activeProfile.data.quizHistory[activeQuizSet.id] ?? null;

  const resetQuiz = (nextId?: string) => {
    if (nextId) setSelectedQuizId(nextId);
    setQuestionIndex(0);
    setSelectedOption(null);
    setHadWrongAttempt(false);
    setFirstTryCorrect(0);
    setQuizFinished(false);
  };

  const handleSelectOption = (idx: number) => {
    if (selectedOption === currentQuestion.correctIndex) return;
    setSelectedOption(idx);
    if (idx === currentQuestion.correctIndex) {
      if (!hadWrongAttempt) setFirstTryCorrect((c) => c + 1);
    } else {
      setHadWrongAttempt(true);
    }
  };

  const handleNext = () => {
    if (safeIndex + 1 < totalQuestions) {
      setQuestionIndex((i) => i + 1);
      setSelectedOption(null);
      setHadWrongAttempt(false);
    } else {
      recordQuizCompletion(activeQuizSet.id, activeQuizSet.title, firstTryCorrect, totalQuestions);
      setQuizFinished(true);
    }
  };

  // Match FS4KIDS episode to the currently viewed sermon week if available
  const targetDate = activeSermon?.sermonDate ?? latestSermon?.sermonDate ?? null;
  const orderedEpisodes = useMemo(() => {
    if (!targetDate) return kidsEpisodes.slice(0, 6);
    const matched = kidsEpisodes.filter((ep) => ep.sermonDate === targetDate);
    const rest = kidsEpisodes.filter((ep) => ep.sermonDate !== targetDate);
    return [...matched, ...rest].slice(0, 6);
  }, [kidsEpisodes, targetDate]);
  const hasMatchedWeekEpisode = Boolean(
    targetDate && orderedEpisodes.some((ep) => ep.sermonDate === targetDate)
  );

  const talkPrompt = activeSermon?.talkTogetherPrompt ?? latestSermon?.talkTogetherPrompt;

  return (
    <section
      id="kids-family"
      className="fs-section"
      aria-labelledby="fs-kids-heading"
    >
      <div className="fs-section-head">
        <div className="fs-section-head-copy">
          <span className="fs-kicker fs-kicker--sage">Kids &amp; Family</span>
          <h2 id="fs-kids-heading" className="fs-section-title">
            Learn &amp; Reflect Together
          </h2>
          <p className="fs-section-sub">
            A calm weekly quiz, a table discussion prompt, and MTA’s Friday Sermon 4 Kids — made for children, teens, and parents alike.
          </p>
        </div>
      </div>

      {talkPrompt && (
        <div className="fs-talk-card" role="note">
          <span className="fs-talk-icon" aria-hidden="true">
            <AppIcon name="users" size={18} />
          </span>
          <blockquote className="fs-talk-quote">
            <span className="fs-talk-label">Talk together</span>
            <p className="fs-talk-text">
              <HonorificText text={talkPrompt} />
            </p>
          </blockquote>
        </div>
      )}

      {/* Interactive Weekly & Landmark Quiz */}
      <div className="fs-quiz-card" aria-label="Interactive Friday Sermon quiz">
        <div className="fs-quiz-switcher" role="tablist" aria-label="Choose a quiz">
          {quizSets.map((q) => {
            const active = q.id === activeQuizSet.id;
            const completedRec = activeProfile.data.quizHistory[q.id];
            return (
              <button
                key={q.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`fs-quiz-tab${active ? ' fs-quiz-tab--active' : ''}`}
                onClick={() => resetQuiz(q.id)}
              >
                {completedRec && (
                  <AppIcon name="check" size={12} strokeWidth={2.7} className="fs-quiz-tab-check" />
                )}
                <span>
                  {q.id === 'live-latest-friday-sermon'
                    ? `This Week (${latestSermon?.shortDate ?? 'Live'})`
                    : q.sermonDates === 'Universal Guidance'
                      ? 'About Friday Sermon'
                      : 'Spiritual Fortress'}
                </span>
              </button>
            );
          })}
        </div>

        {quizFinished ? (
          <div className="fs-quiz-summary">
            <span className="fs-kicker fs-kicker--sage">{activeQuizSet.sermonDates}</span>
            <h3 className="fs-quiz-prompt">MashaAllah — Quiz Complete</h3>
            <p className="fs-quiz-summary-copy">
              Answered {firstTryCorrect} of {totalQuestions} on the first try
              {activeQuizHistory && activeQuizHistory.attempts > 1
                ? ` · Best for ${activeProfile.name}: ${activeQuizHistory.bestScore}/${activeQuizHistory.total}`
                : ` · Saved to ${activeProfile.name}`}
              .
            </p>
            <div className="fs-quiz-actions">
              <button type="button" className="btn btn-primary" onClick={() => resetQuiz()}>
                Try Again
              </button>
              <a
                href={activeQuizSet.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary"
              >
                Read Source ↗
              </a>
            </div>
          </div>
        ) : (
          <div className="fs-quiz-body">
            <div className="fs-quiz-meta">
              <span className="fs-kicker">
                Question {safeIndex + 1} of {totalQuestions}
              </span>
              <span className="fs-quiz-source">
                {activeQuizSet.id === 'live-latest-friday-sermon' &&
                latestSermon?.generationMode === 'atfal-usa-form'
                  ? `Atfal USA · ${activeQuizSet.sermonDates}`
                  : <HonorificText text={currentQuestion.sermonCitation} />}
              </span>
            </div>

            <h3 className="fs-quiz-prompt">
              <HonorificText text={currentQuestion.prompt} />
            </h3>

            <div className="fs-quiz-options" role="group" aria-label="Answer choices">
              {currentQuestion.options.map((opt, idx) => {
                const chosen = selectedOption === idx;
                const correctChoice = chosen && idx === currentQuestion.correctIndex;
                const gentleChoice = chosen && idx !== currentQuestion.correctIndex;
                const cls = correctChoice
                  ? 'fs-quiz-option fs-quiz-option--correct'
                  : gentleChoice
                    ? 'fs-quiz-option fs-quiz-option--gentle'
                    : 'fs-quiz-option';
                return (
                  <button
                    key={idx}
                    type="button"
                    className={cls}
                    aria-pressed={chosen}
                    onClick={() => handleSelectOption(idx)}
                  >
                    <span className="fs-quiz-letter" aria-hidden="true">
                      {LETTERS[idx] ?? idx + 1}
                    </span>
                    <span className="fs-quiz-option-text">
                      <HonorificText text={opt} />
                    </span>
                  </button>
                );
              })}
            </div>

            {isCorrect && (
              <div className="fs-quiz-feedback fs-quiz-feedback--correct" role="status">
                <strong>Well done!</strong>
                <p>
                  <HonorificText text={currentQuestion.explanation} />
                </p>
                <div className="fs-quiz-feedback-actions">
                  <button type="button" className="btn btn-primary" onClick={handleNext}>
                    <span>{safeIndex + 1 < totalQuestions ? 'Next Question' : 'See Result'}</span>
                    <ChevronIcon direction="right" size={14} />
                  </button>
                </div>
              </div>
            )}

            {isWrong && (
              <div className="fs-quiz-feedback fs-quiz-feedback--gentle" role="status">
                <strong>Have another try</strong>
                <p>
                  <HonorificText text="Think back to Huzoor (aba)’s guidance and pick another option." />
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Collapsible MTA Friday Sermon 4 Kids Episodes (collapsed by default) */}
      <div className="fs-fs4kids-wrap">
        <button
          type="button"
          className={`fs-fs4kids-toggle${fs4kidsOpen ? ' fs-fs4kids-toggle--open' : ''}`}
          aria-expanded={fs4kidsOpen}
          aria-controls="fs-fs4kids-panel"
          onClick={() => setFs4kidsOpen((prev) => !prev)}
        >
          <span className="fs-fs4kids-toggle-left">
            <span className="fs-fs4kids-toggle-icon" aria-hidden="true">
              <AppIcon name="video" size={18} />
            </span>
            <span className="fs-fs4kids-toggle-copy">
              <span className="fs-fs4kids-toggle-title">MTA Friday Sermon 4 Kids</span>
              <span className="fs-fs4kids-toggle-sub">
                {hasMatchedWeekEpisode
                  ? 'This week’s episode ready to watch'
                  : 'Weekly video episodes for younger listeners'}
              </span>
            </span>
          </span>
          <span className="fs-fs4kids-toggle-right">
            <span className={`fs-mini-badge${hasMatchedWeekEpisode ? ' fs-mini-badge--sage' : ''}`}>
              <span className="fs-pill-text">
                {kidsLoading
                  ? 'Loading…'
                  : orderedEpisodes.length > 0
                    ? `${orderedEpisodes.length} episode${orderedEpisodes.length === 1 ? '' : 's'}`
                    : 'Watch on MTA'}
              </span>
            </span>
            <ChevronIcon direction={fs4kidsOpen ? 'up' : 'down'} size={16} />
          </span>
        </button>

        {fs4kidsOpen && (
          <div id="fs-fs4kids-panel" className="fs-fs4kids-panel">
            {kidsLoading ? (
              <div className="fs-archive-status" role="status">
                <AppIcon name="spinner" size={16} className="sap-spin" />
                <span>Loading latest episodes from MTA…</span>
              </div>
            ) : orderedEpisodes.length === 0 ? (
              <div className="fs-kids-fallback">
                <p>Watch kid-friendly weekly Friday Sermon summaries directly on MTA International.</p>
                <a
                  href={kidsBrandUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary"
                >
                  <span>Open Friday Sermon 4 Kids</span>
                  <AppIcon name="external-link" size={14} />
                </a>
              </div>
            ) : (
              <div className="fs-kids-grid">
                {orderedEpisodes.map((ep) => {
                  const isMatchedWeek = Boolean(targetDate && ep.sermonDate === targetDate);
                  const thumbFailed = Boolean(brokenThumbs[ep.pid]);
                  return (
                    <a
                      key={ep.pid}
                      href={ep.watchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`fs-kids-card${isMatchedWeek ? ' fs-kids-card--matched' : ''}`}
                    >
                      <div className="fs-kids-thumb-wrap">
                        {ep.thumbnailUrl && !thumbFailed ? (
                          <img
                            src={ep.thumbnailUrl}
                            alt=""
                            className="fs-kids-thumb"
                            loading="lazy"
                            decoding="async"
                            onError={() =>
                              setBrokenThumbs((prev) => ({ ...prev, [ep.pid]: true }))
                            }
                          />
                        ) : (
                          <div className="fs-kids-thumb-fallback" aria-hidden="true">
                            <AppIcon name="video" size={26} />
                          </div>
                        )}
                        <span className={`fs-kids-badge${isMatchedWeek ? ' fs-kids-badge--matched' : ''}`}>
                          <span className="fs-pill-text">
                            {isMatchedWeek ? 'This Week’s Episode' : 'FS4KIDS'}
                          </span>
                        </span>
                      </div>
                      <div className="fs-kids-card-body">
                        <h4 className="fs-kids-title">
                          <HonorificText text={ep.title} />
                        </h4>
                        <p className="fs-kids-desc">
                          <HonorificText text={ep.description} />
                        </p>
                        <span className="fs-kids-cta">
                          <span>Watch on MTA</span>
                          <AppIcon name="external-link" size={13} />
                        </span>
                      </div>
                    </a>
                  );
                })}
              </div>
            )}

            <div className="fs-fs4kids-footer">
              <a
                href={kidsBrandUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="fs-text-link"
              >
                <span>Browse all FS4KIDS on MTA</span>
                <AppIcon name="external-link" size={14} />
              </a>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export default KidsFamilySection;
