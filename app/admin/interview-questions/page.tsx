import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { Pencil, Trash2 } from 'lucide-react';
import { FormButton } from '@/app/form-button';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import {
  INTERVIEW_LEVELS,
  INTERVIEW_QUESTION_PHASES,
  normalizeInterviewQuestionPhase,
  parseInterviewFollowUps,
  type InterviewQuestionPhase,
} from '@/lib/interview';
import { countInterviewQuestionsByLevel, pageInterviewQuestions, type InterviewQuestionRow } from '@/lib/interview-questions';
import { fail, succeed } from '@/lib/validate';
import styles from './interview-questions.module.css';

export const dynamic = 'force-dynamic';

const PATH = '/admin/interview-questions';

const PHASE_LABELS: Record<InterviewQuestionPhase, string> = {
  background: 'Background & motivation',
  behavioral: 'Behavioral example',
  problemsolving: 'Problem solving',
  technical: 'Technical / role-relevant',
  closing: 'Closing',
};

async function save(f: FormData) {
  'use server';
  await need(true);

  const rawId = String(f.get('id') ?? '').trim();
  const id = rawId ? Number(rawId) : 0;
  const level = String(f.get('level') ?? '');
  const phase = String(f.get('phase') ?? '');
  const question = String(f.get('question') ?? '').trim();
  const followUps = parseInterviewFollowUps(String(f.get('follow_ups') ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean));
  const required = f.get('required') === 'on' ? 1 : 0;
  const active = f.get('active') === 'on' ? 1 : 0;
  const sortOrder = Number(f.get('sort_order'));

  if (rawId && (!Number.isInteger(id) || id < 1)) fail(PATH, 'Invalid question.');
  if (!INTERVIEW_LEVELS.some((item) => item.key === level)) fail(PATH, 'Choose a valid interview level.');
  if (!INTERVIEW_QUESTION_PHASES.includes(phase as InterviewQuestionPhase)) fail(PATH, 'Choose a valid phase.');
  if (!question) fail(PATH, 'Question text is required.');
  if (question.length > 1200) fail(PATH, 'Question must be 1,200 characters or fewer.');
  if (followUps.length > 6 || followUps.some((followUp) => followUp.text.length > 400)) {
    fail(PATH, 'Use at most 6 follow-ups of 400 characters or fewer, one per line.');
  }
  if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 9999) fail(PATH, 'Order must be a number from 0 to 9,999.');

  if (id) {
    const existing = await sql`select id from interview_questions where id=${id}`;
    if (!existing.length) fail(PATH, 'That question no longer exists.');
    await sql`
      update interview_questions
      set level=${level}, phase=${phase}, question=${question}, follow_ups=${JSON.stringify(followUps)},
          required=${required}, active=${active}, sort_order=${sortOrder}
      where id=${id}
    `;
  } else {
    await sql`
      insert into interview_questions(level,phase,question,follow_ups,required,active,sort_order)
      values (${level},${phase},${question},${JSON.stringify(followUps)},${required},${active},${sortOrder})
    `;
  }

  revalidatePath(PATH);
  succeed(PATH, id ? 'Question saved.' : 'Question added.');
}

async function del(f: FormData) {
  'use server';
  await need(true);

  const id = Number(f.get('id'));
  if (!Number.isInteger(id) || id < 1) fail(PATH, 'Invalid question.');
  await sql`delete from interview_questions where id=${id}`;
  revalidatePath(PATH);
  succeed(PATH, 'Question deleted.');
}

function QuestionForm({ question }: { question?: InterviewQuestionRow }) {
  const level = question?.level ?? 'early_career';
  const phase = normalizeInterviewQuestionPhase(question?.phase);
  return (
    <form action={save} className="form-grid">
      <input type="hidden" name="id" value={question?.id ?? ''} />
      <label className="field-label">
        Level
        <select className="field-input" name="level" defaultValue={level} required>
          {INTERVIEW_LEVELS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
        </select>
      </label>
      <label className="field-label">
        Phase
        <select className="field-input" name="phase" defaultValue={phase} required>
          {INTERVIEW_QUESTION_PHASES.map((key) => <option key={key} value={key}>{PHASE_LABELS[key]}</option>)}
        </select>
        <span className="field-help">Questions are asked in sort order; the phase is a label for your own planning.</span>
      </label>
      <label className="field-label">
        Sort order
        <input className="field-input" name="sort_order" type="number" min={0} max={9999} step={1} defaultValue={question?.sortOrder ?? 0} required />
      </label>
      <label className="field-label form-grid-full">
        Question (spoken by the interviewer)
        <span className="field-help">Write the exact wording. Generic sample questions are not used.</span>
        <textarea className="field-input field-textarea" name="question" rows={3} maxLength={1200} defaultValue={question?.question ?? ''} required />
      </label>
      <label className="field-label form-grid-full">
        Follow-ups (one per line)
        <textarea className="field-input field-textarea" name="follow_ups" rows={4} maxLength={3000} defaultValue={question?.followUps.map((followUp) => (followUp.required ? followUp.text : `optional: ${followUp.text}`)).join('\n') ?? ''} />
        <span className="field-help">Required by default: each line is asked in order after the primary answer. Prefix a line with <code>optional:</code> to keep it as an adaptive probe.</span>
      </label>
      <label className="field-label">
        <span>Required</span>
        <input type="checkbox" name="required" defaultChecked={question ? question.required : true} />
        <span className="field-help">If selected for an interview, a required checkpoint must be assessed before completion (covered, not demonstrated, or declined). Optional questions can be skipped.</span>
      </label>
      <label className="field-label">
        <span>Active</span>
        <input type="checkbox" name="active" defaultChecked={question ? question.active : true} />
        <span className="field-help">Inactive questions are never asked. A level with no active questions cannot start.</span>
      </label>
      <div className="form-grid-full">
        <FormButton pendingLabel="Saving…">{question ? 'Save question' : 'Add question'}</FormButton>
      </div>
    </form>
  );
}

export default async function ManageInterviewQuestionsPage({
  searchParams,
}: {
  searchParams: Promise<{ err?: string; ok?: string; edit?: string; page?: string }>;
}) {
  await need(true);
  const params = await searchParams;
  const pageSize = 20;
  const levelCounts = await countInterviewQuestionsByLevel();
  const totalCount = levelCounts.reduce((sum, item) => sum + item.total, 0);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const requestedPage = Number(params.page);
  const page = Math.min(totalPages, Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1);
  const questions = await pageInterviewQuestions(pageSize, (page - 1) * pageSize);
  const editingId = Number(params.edit) || 0;
  const editing = questions.find((row) => row.id === editingId);

  return (
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">Interview questions</h1>
          <p className="page-subtitle">
            Set the questions Maya asks at each level. The first selected question by sort order opens the interview;
            each selected required question must be covered for the interview to finish as complete. Previously used questions are reused after the available questions have all been used.
          </p>
        </div>
      </header>

      <div className="space-y-4">
        {params.err && <p role="alert" className="alert-error">{params.err}</p>}
        {params.ok && <p role="status" className="alert-success">{params.ok}</p>}

        <section className={styles.levelCards} aria-label="Question sets by level">
          {INTERVIEW_LEVELS.map((level) => {
            const counts = levelCounts.find((item) => item.level === level.key);
            const activeCount = counts?.active ?? 0;
            const total = counts?.total ?? 0;
            const label = level.key === 'mid' ? 'Mid' : level.label;
            return (
              <article key={level.key} className={styles.levelCard} data-ready={activeCount > 0}>
                <div className={styles.cardHeading}>
                  <h2>{label}</h2>
                  <span className={activeCount > 0 ? styles.readyBadge : styles.emptyBadge}>
                    {activeCount > 0 ? 'Ready' : 'Needs questions'}
                  </span>
                </div>
                <p className={styles.cardCount}>{activeCount}<span> active</span></p>
                <p className={styles.cardMeta}>{total} total question{total === 1 ? '' : 's'}</p>
              </article>
            );
          })}
        </section>

        {editing && (
          <section id="edit-question" className="editor-panel p-4 animate-in">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="font-semibold wrap-anywhere">Edit question #{editing.id}</h2>
              <Link className="btn-secondary" href={PATH}>Cancel</Link>
            </div>
            <QuestionForm key={editing.id} question={editing} />
          </section>
        )}

        <details className="editor-panel" open={params.err && !editing ? true : undefined}>
          <summary className="editor-summary">Add question</summary>
          <div className="editor-body"><QuestionForm /></div>
        </details>

        {questions.length === 0 ? (
          <div className="table-panel"><p className="muted px-4 py-6">No questions yet. Add one for each level you want students to practise.</p></div>
        ) : (
          <section className={styles.tree} aria-label="Interview question tree">
            {INTERVIEW_LEVELS.map((level) => {
              const rows = questions.filter((row) => row.level === level.key);
              if (!rows.length) return null;
              const total = levelCounts.find((item) => item.level === level.key)?.total ?? rows.length;
              const label = level.key === 'mid' ? 'Mid' : level.label;
              return (
                <details key={level.key} className={`editor-panel ${styles.levelGroup}`} open>
                  <summary className={`editor-summary ${styles.levelSummary}`}>
                    <span>{label}</span>
                    <span className={styles.levelSummaryMeta}>{rows.length} shown · {total} total</span>
                  </summary>
                  <div className={styles.tablePanel} role="region" aria-label={`${label} questions`} tabIndex={0}>
                    <table className={`data-table ${styles.questionTable}`}>
                      <thead>
                        <tr>
                          <th scope="col">Phase</th>
                          <th scope="col">Order</th>
                          <th scope="col">Question</th>
                          <th scope="col">Settings</th>
                          <th scope="col">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row) => (
                          <tr key={row.id}>
                            <td data-label="Phase">{PHASE_LABELS[normalizeInterviewQuestionPhase(row.phase)]}</td>
                            <td data-label="Order">{row.sortOrder}</td>
                            <td data-label="Question" className="wrap-anywhere">
                              <span className={styles.questionText}>{row.question}</span>
                              {row.followUps.length > 0 && (
                                <details className={styles.followUps}>
                                  <summary>{row.followUps.length} follow-up{row.followUps.length === 1 ? '' : 's'}</summary>
                                  <ul>{row.followUps.map((followUp, index) => <li key={`${row.id}-${index}`}>{followUp.required ? '' : 'Optional: '}{followUp.text}</li>)}</ul>
                                </details>
                              )}
                            </td>
                            <td data-label="Settings">
                              <div className={styles.settings}>
                                <span className={row.required ? styles.requiredBadge : styles.optionalBadge}>{row.required ? 'Required' : 'Optional'}</span>
                                <span className={row.active ? styles.activeBadge : styles.inactiveBadge}>{row.active ? 'Active' : 'Inactive'}</span>
                              </div>
                            </td>
                            <td data-label="Actions">
                              <div className={styles.actions}>
                                <Link className={`btn-secondary ${styles.iconButton}`} href={`${PATH}?page=${page}&edit=${row.id}#edit-question`} title={`Edit question #${row.id}`} aria-label={`Edit question #${row.id}`}>
                                  <Pencil size={16} aria-hidden="true" />
                                </Link>
                                <form action={del}>
                                  <input type="hidden" name="id" value={row.id} />
                                  <FormButton className={`btn-danger ${styles.iconButton}`} pendingLabel="Deleting…" iconLabel={`Delete question #${row.id}`} confirmation={`Delete question #${row.id}?`}>
                                    <Trash2 size={16} aria-hidden="true" />
                                  </FormButton>
                                </form>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              );
            })}
          </section>
        )}

        {totalPages > 1 && (
          <nav className={styles.pagination} aria-label="Interview questions pages">
            {page > 1 ? <Link className="btn-secondary" href={`${PATH}?page=${page - 1}`}>Previous</Link> : <span className="btn-secondary" aria-disabled="true">Previous</span>}
            <span className={styles.pageCount}>Page {page} of {totalPages} <span>· {totalCount} questions</span></span>
            {page < totalPages ? <Link className="btn-secondary" href={`${PATH}?page=${page + 1}`}>Next</Link> : <span className="btn-secondary" aria-disabled="true">Next</span>}
          </nav>
        )}
      </div>
    </div>
  );
}
