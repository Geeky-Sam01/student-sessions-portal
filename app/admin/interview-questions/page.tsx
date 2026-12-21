import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { FormButton } from '@/app/form-button';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import {
  INTERVIEW_LEVELS,
  INTERVIEW_QUESTION_PHASES,
  normalizeInterviewQuestionPhase,
  type InterviewQuestionPhase,
} from '@/lib/interview';
import { listInterviewQuestions, type InterviewQuestionRow } from '@/lib/interview-questions';
import { fail, succeed } from '@/lib/validate';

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

  const id = Number(f.get('id')) || 0;
  const level = String(f.get('level') ?? '');
  const phase = String(f.get('phase') ?? '');
  const question = String(f.get('question') ?? '').trim();
  const followUps = String(f.get('follow_ups') ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const required = f.get('required') === 'on' ? 1 : 0;
  const active = f.get('active') === 'on' ? 1 : 0;
  const sortOrder = Number(f.get('sort_order'));

  if (!INTERVIEW_LEVELS.some((item) => item.key === level)) fail(PATH, 'Choose a valid interview level.');
  if (!INTERVIEW_QUESTION_PHASES.includes(phase as InterviewQuestionPhase)) fail(PATH, 'Choose a valid phase.');
  if (!question) fail(PATH, 'Question text is required.');
  if (question.length > 1200) fail(PATH, 'Question must be 1,200 characters or fewer.');
  if (followUps.length > 6 || followUps.some((line) => line.length > 400)) {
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
        Follow-ups (optional, one per line)
        <textarea className="field-input field-textarea" name="follow_ups" rows={4} maxLength={2400} defaultValue={question?.followUps.join('\n') ?? ''} />
      </label>
      <label className="field-label">
        <span>Required</span>
        <input type="checkbox" name="required" defaultChecked={question ? question.required : true} />
        <span className="field-help">If selected for an interview, a required checkpoint must be covered before completion. Optional questions can be skipped.</span>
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
  searchParams: Promise<{ err?: string; ok?: string; edit?: string }>;
}) {
  await need(true);
  const params = await searchParams;
  const questions = await listInterviewQuestions();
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

        {INTERVIEW_LEVELS.map((level) => {
          const rows = questions.filter((row) => row.level === level.key);
          const activeCount = rows.filter((row) => row.active).length;
          return (
            <p key={level.key} className={activeCount ? 'muted' : 'alert-error'}>
              {level.label}: {activeCount} active question{activeCount === 1 ? '' : 's'}
              {activeCount ? '' : ' — students cannot start an interview at this level until you add one.'}
            </p>
          );
        })}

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

        <div className="table-panel" role="region" aria-label="Interview questions" tabIndex={0}>
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Level</th>
                <th scope="col">Phase</th>
                <th scope="col">Order</th>
                <th scope="col">Question</th>
                <th scope="col">Checkpoint</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {questions.length === 0 && (
                <tr><td colSpan={7} className="muted px-4 py-6">No questions yet. Add one for each level you want students to practise.</td></tr>
              )}
              {questions.map((row) => (
                <tr key={row.id}>
                  <td data-label="Level">{INTERVIEW_LEVELS.find((item) => item.key === row.level)?.label ?? row.level}</td>
                  <td data-label="Phase">{PHASE_LABELS[normalizeInterviewQuestionPhase(row.phase)]}</td>
                  <td data-label="Order">{row.sortOrder}</td>
                  <td data-label="Question" className="wrap-anywhere">
                    <span>{row.question}</span>
                    {row.followUps.length > 0 && <span className="field-help">Follow-ups: {row.followUps.join(' · ')}</span>}
                  </td>
                  <td data-label="Checkpoint">{row.required ? 'Required' : 'Optional'}</td>
                  <td data-label="Status">{row.active ? 'Active' : 'Inactive'}</td>
                  <td data-label="Actions">
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                      <Link className="btn-secondary" href={`${PATH}?edit=${row.id}#edit-question`}>Edit</Link>
                      <form action={del}>
                        <input type="hidden" name="id" value={row.id} />
                        <FormButton className="btn-danger" pendingLabel="Deleting…" confirmation={`Delete question #${row.id}?`}>Delete</FormButton>
                      </form>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
