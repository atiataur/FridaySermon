import { useEffect, useMemo, useState } from 'react';
import {
  buildLiveSermonQuizSet,
  type FridaySermonQuizSet,
  type LiveFridaySermonData,
} from '../services/fridaySermonService';
import { LANDMARK_SERMON_QUIZZES } from '../data/landmarkQuizzes';
import { useProfiles } from '../context/ProfileContext';
import { AppIcon, ChevronIcon, HonorificText } from './ui';

export interface QuizViewProps {
  activeSermon: LiveFridaySermonData | null;
  latestSermon: LiveFridaySermonData | null;
  atfalQuizUrl: string;
  nasiratQuizUrl: string;
}

const LETTERS = ['A', 'B', 'C', 'D'];

export function QuizView({
  activeSermon,
  latestSermon,
  atfalQuizUrl,
  nasiratQuizUrl,
}: QuizViewProps) {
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
  const [talkOpen, setTalkOpen] = useState<boolean>(false);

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

  // Reset transient quiz attempt state when switching profiles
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

  const talkPrompt = activeSermon?.talkTogetherPrompt ?? latestSermon?.talkTogetherPrompt;

  return (
    <div className="fs-stage">
      {/* Interactive Quiz front and center */}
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
            <h1 className="fs-quiz-prompt">MashaAllah — Quiz Complete</h1>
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

            <h1 className="fs-quiz-prompt">
              <HonorificText text={currentQuestion.prompt} />
            </h1>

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

      {/* Collapsed-by-default Table Discussion Prompt */}
      {talkPrompt && (
        <div className="fs-disclosure-card">
          <button
            type="button"
            className={`fs-fs4kids-toggle${talkOpen ? ' fs-fs4kids-toggle--open' : ''}`}
            aria-expanded={talkOpen}
            aria-controls="fs-talk-panel"
            onClick={() => setTalkOpen((prev) => !prev)}
          >
            <span className="fs-fs4kids-toggle-left">
              <span className="fs-fs4kids-toggle-icon fs-toggle-icon--sage" aria-hidden="true">
                <AppIcon name="users" size={18} />
              </span>
              <span className="fs-fs4kids-toggle-copy">
                <span className="fs-fs4kids-toggle-title">Talk Together</span>
                <span className="fs-fs4kids-toggle-sub">
                  Family discussion question for this week
                </span>
              </span>
            </span>
            <span className="fs-fs4kids-toggle-right">
              <ChevronIcon direction={talkOpen ? 'up' : 'down'} size={16} />
            </span>
          </button>

          {talkOpen && (
            <div id="fs-talk-panel" className="fs-talk-panel">
              <blockquote className="fs-talk-quote">
                <p className="fs-talk-text">
                  <HonorificText text={talkPrompt} />
                </p>
              </blockquote>
            </div>
          )}
        </div>
      )}

      {/* Compact External Weekly Quiz Links */}
      <div className="fs-quiz-external-row" aria-label="External weekly quizzes">
        <a
          href={atfalQuizUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="fs-portal-link"
        >
          <span>Atfal USA Weekly Quiz</span>
          <span className="fs-portal-tag">Open ↗</span>
        </a>
        <a
          href={nasiratQuizUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="fs-portal-link"
        >
          <span>Nasirat USA Weekly Quiz</span>
          <span className="fs-portal-tag">Open ↗</span>
        </a>
      </div>
    </div>
  );
}

export default QuizView;
