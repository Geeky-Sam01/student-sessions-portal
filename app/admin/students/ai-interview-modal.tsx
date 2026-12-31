'use client';

import { useActionState, useCallback, useEffect, useState } from 'react';
import { ClipboardList, X } from 'lucide-react';
import styles from './student-table.module.css';
import { FormButton } from '@/app/form-button';
import { formatInterviewCostUsd, formatInterviewSeconds } from '@/lib/interview';
import {
  loadInterviewDetails,
  runInterviewGrade,
  type AdminInterviewDetails,
  type GradeActionResult,
} from './actions';

function checkpointLabel(status: string) {
  if (status === 'primary_only' || /^(?:followup(?:_partial)?|probe)_covered:/.test(status)) {
    return 'Primary answered · follow-up incomplete · review only';
  }
  if (status === 'partial') return 'Partial answer · review only';
  return status.replaceAll('_', ' ');
}

export type AdminInterviewAttempt = {
  id: number;
  levelLabel: string;
  whenLabel: string;
  endReasonLabel: string;
  counted: boolean;
  durationSeconds: number;
  sttSeconds: number;
  llmInputTokens: number;
  llmOutputTokens: number;
  ttsCharacters: number;
  estCostUsd: number;
};

type AiInterviewModalProps = {
  studentId: number;
  studentName: string;
  username: string;
  activated: boolean;
  levelLabel: string;
  attempts: AdminInterviewAttempt[];
};

const VERDICT_LABELS: Record<string, string> = {
  strong_yes: 'Strong yes',
  yes: 'Yes',
  mixed: 'Mixed',
  no: 'No',
};

function formatGradedAt(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toISOString().slice(0, 16).replace('T', ' ');
  }
}

function AttemptCard({
  attempt,
  studentName,
  loadDetails,
}: {
  attempt: AdminInterviewAttempt;
  studentName: string;
  loadDetails: boolean;
}) {
  const [state, action] = useActionState(runInterviewGrade, {} as GradeActionResult);
  const [details, setDetails] = useState<AdminInterviewDetails | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      setDetails(await loadInterviewDetails(attempt.id));
    } catch {
      setLoadError('Could not load this attempt’s details. Close and reopen the dialog to try again.');
    } finally {
      setLoading(false);
    }
  }, [attempt.id]);

  // Transcripts and grades are fetched only when this dialog is actually opened.
  useEffect(() => {
    if (loadDetails && !details && !loading) void load();
  }, [loadDetails, details, loading, load]);

  // A successful (re)grade stores a new grade_json, so refresh the stored details.
  useEffect(() => {
    if (state.ok) void load();
  }, [state.ok, load]);

  const grade = details?.grade ?? null;
  const messages = details?.messages ?? [];
  const totalCost = attempt.estCostUsd;

  return (
    <article className="ai-modal-attempt">
      <header className="ai-modal-attempt-head">
        <div>
          <p className="ai-modal-attempt-title">
            {attempt.whenLabel} <span className="muted">· {attempt.levelLabel}</span>
          </p>
          <p className="ai-modal-attempt-sub">
            <span className={attempt.counted ? 'ai-pill ai-pill-neutral' : 'ai-pill ai-pill-muted'}>
              {attempt.endReasonLabel}
              {attempt.counted ? '' : ' (cap-exempt)'}
            </span>
            <span>{formatInterviewSeconds(attempt.durationSeconds)}</span>
            <span title="Rough estimate of Deepgram + OpenRouter usage for this attempt">
              ~{formatInterviewCostUsd(totalCost)} est.
            </span>
          </p>
        </div>
        <form action={action} className="ai-modal-grade-form">
          <input type="hidden" name="attemptId" value={attempt.id} />
          <FormButton className="btn-secondary interview-small-btn" pendingLabel="Grading…">
            {grade ? 'Re-grade interview' : 'Run interview Grader'}
          </FormButton>
        </form>
      </header>

      {state.error && (
        <p role="alert" className="alert-error">
          {state.error}
        </p>
      )}
      {loadError && (
        <p role="alert" className="alert-error">
          {loadError}
        </p>
      )}

      {details && details.checkpoints.length > 0 && <div className="ai-grade-dims">
        <h4>Checkpoint progress</h4>
        {details.checkpoints.map((checkpoint) => <p key={checkpoint.id}>{checkpoint.question} · {checkpointLabel(checkpoint.status)}</p>)}
      </div>}

      <dl className="ai-modal-usage">
        <div>
          <dt>STT</dt>
          <dd>{attempt.sttSeconds}s</dd>
        </div>
        <div>
          <dt>LLM in / out</dt>
          <dd>
            {attempt.llmInputTokens.toLocaleString('en-US')} / {attempt.llmOutputTokens.toLocaleString('en-US')} tok
          </dd>
        </div>
        <div>
          <dt>TTS</dt>
          <dd>{attempt.ttsCharacters.toLocaleString('en-US')} chars</dd>
        </div>
        <div>
          <dt>Est. cost</dt>
          <dd>~{formatInterviewCostUsd(attempt.estCostUsd)}</dd>
        </div>
      </dl>

      {grade ? (
        <section className="ai-grade" aria-label="Interview grade">
          <div className="ai-grade-head">
            <div className="ai-grade-score">
              {grade.overallScore === null ? <span>Insufficient evidence</span> : <><span className="ai-grade-score-value">{grade.overallScore}</span><span className="ai-grade-score-max">/100</span></>}
            </div>
            <div className="ai-grade-summary">
              {grade.overallScore !== null && <span className={`ai-pill ai-pill-verdict ai-pill-verdict-${grade.verdict}`}>
                {VERDICT_LABELS[grade.verdict] ?? grade.verdict}
              </span>}
              <p>{grade.summary}</p>
            </div>
          </div>
          {grade.questions && grade.questions.length > 0 && (
            <div className="ai-grade-dims">
              <h4>Question assessments</h4>
              <p>{grade.questions.filter((question) => question.status === 'assessed').length} of {grade.questions.length} questions contributed to the score.</p>
              <p className="muted">The model generates criteria and infers the relevance of each quoted response. Review the transcript before relying on these assessments.</p>
              {grade.questions.map((question) => (
                <div className="ai-grade-dim" key={question.questionId}>
                  <strong>{question.question}</strong>
                  <p>Criterion: {question.rubric}</p>
                  {question.status === 'assessed' ? (
                    <p>Score: {question.score}/100 · Suggested evidence: “{question.evidence}”</p>
                  ) : <p>Not assessed</p>}
                </div>
              ))}
            </div>
          )}
          {grade.dimensions.length > 0 && (
            <div className="ai-grade-dims">
              {grade.dimensions.map((dimension) => (
                <div className="ai-grade-dim" key={dimension.name}>
                  <div className="ai-grade-dim-head">
                    <span>{dimension.name}</span>
                    <span className="tabular-nums">{dimension.score}</span>
                  </div>
                  <div className="ai-grade-bar" aria-hidden="true">
                    <span style={{ width: `${Math.max(0, Math.min(100, dimension.score))}%` }} />
                  </div>
                  <p>{dimension.feedback}</p>
                </div>
              ))}
            </div>
          )}
          <div className="ai-grade-lists">
            {grade.strengths.length > 0 && (
              <div>
                <h4>Strengths</h4>
                <ul>
                  {grade.strengths.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
            {grade.improvements.length > 0 && (
              <div>
                <h4>Improvements</h4>
                <ul>
                  {grade.improvements.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
            {grade.nextSteps.length > 0 && (
              <div>
                <h4>Next steps</h4>
                <ul>
                  {grade.nextSteps.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <p className="ai-grade-meta">
            Graded {formatGradedAt(grade.gradedAt)} · {grade.model}
          </p>
        </section>
      ) : loading ? (
        <p className="ai-modal-hint">Loading interview details…</p>
      ) : (
        <p className="ai-modal-hint">
          No grade yet. Run the grader to evaluate {studentName}&apos;s answers from the transcript below.
        </p>
      )}

      {messages.length > 0 ? (
        <details className="ai-modal-transcript">
          <summary>Transcript ({messages.length} turns)</summary>
          <div className="ai-modal-transcript-body">
            {messages.map((message) => (
              <div
                className={`ai-modal-turn ai-modal-turn-${message.role === 'user' ? 'student' : 'interviewer'}`}
                key={message.seq}
              >
                <span>{message.role === 'user' ? 'Student' : 'Interviewer'}</span>
                <p>{message.text}</p>
              </div>
            ))}
          </div>
        </details>
      ) : (
        <p className="ai-modal-hint">
          {loading ? 'Loading transcript…' : 'No transcript was recorded for this attempt.'}
        </p>
      )}
    </article>
  );
}

export function AiInterviewModal({
  studentId,
  studentName,
  username,
  activated,
  levelLabel,
  attempts,
}: AiInterviewModalProps) {
  const [open, setOpen] = useState(false);
  const titleId = `ai-interview-modal-title-${studentId}`;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  const totalCost = attempts.reduce((sum, attempt) => sum + attempt.estCostUsd, 0);

  return (
    <>
      <button type="button" className={`btn-secondary ${styles.iconButton}`} aria-label="AI Interview details"
        title="AI Interview details" onClick={() => setOpen(true)}>
        <ClipboardList size={16} aria-hidden="true" />
      </button>
      {open && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <div className="modal-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
            <header className="modal-head">
              <div>
                <h2 id={titleId}>AI Interview details</h2>
                <p className="muted">
                  {studentName} <span className="muted">@{username}</span> ·{' '}
                  {activated ? 'Activated' : 'Locked'} · {levelLabel}
                </p>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Close AI Interview details"
                onClick={() => setOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>
            <div className="modal-body">
              {attempts.length === 0 ? (
                <p className="interview-empty">No finished AI Interview attempts for this student yet.</p>
              ) : (
                <>
                  <div className="ai-modal-summary">
                    <span>
                      <strong>{attempts.length}</strong> attempt{attempts.length === 1 ? '' : 's'}
                    </span>
                    <span>
                      Total est. cost <strong>~{formatInterviewCostUsd(totalCost)}</strong>
                    </span>
                    <span className="muted">Estimate covers Deepgram STT/TTS + OpenRouter LLM tokens.</span>
                  </div>
                  <div className="ai-modal-attempts">
                    {attempts.map((attempt) => (
                      <AttemptCard key={attempt.id} attempt={attempt} studentName={studentName} loadDetails={open} />
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
