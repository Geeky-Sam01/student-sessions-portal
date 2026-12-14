# Student Progress & Completion Tracker — Implementation Plan

**Status:** Implemented 2026-12-14
**Created:** 2026-12-14
**Area:** Student Basic track, admin session attendance, schema
**Estimated effort:** 1–2 focused sessions

> **Current behavior update (2026-12-14):** The initial student self-marking flow below was superseded. Students see completion status only; admins mark or undo assigned sessions. Overall progress counts assigned completions across Basic and Advance against 11 curriculum sessions. The session card shows one Completed status beside its date.

This document is self-contained so another agent session can implement it without the
original conversation. Read `AGENTS.md` first, then this file, then the relevant files
listed under **Implementation order**.

---

## 1. Summary

Students can mark assigned sessions complete and see their progress on the Basic track.
Completion is **one-way for students**, **date-gated** (only sessions dated today or
earlier, using the Asia/Kolkata portal date), and **correctable by an admin**. Admins get
a per-session attendance roster on `/admin/sessions` and progress counts on
`/admin/students`.

Progress is kept separate from `track_progress`, which only drives the Advance track's
"Coming soon" percentage. Do not change that table.

### Confirmed product decisions

| Decision | Choice |
| --- | --- |
| Progress denominator | **All assigned sessions**, including future-dated ones |
| Student undo | **No** — one-way, with a confirmation dialog |
| Future sessions | **Not markable by students** — button hidden and action rejects |
| Admin override | **Yes** — mark or unmark any assigned session, regardless of date |
| Admin control location | **`/admin/sessions`** attendance roster (recommended; see §6) |
| Completion and renewal | Completion rows **persist** across access extension/renewal |
| Unassigned sessions | Completion rows are ignored (queries join `session_access`) |

### Non-goals

- No automatic completion when a link is opened.
- No streaks, badges, certificates, or completion emails.
- No Advance-track progress changes.
- No CSV/export.
- No `marked_by` audit column in v1 (see §12, follow-ups).

---

## 2. Current-state context

Relevant existing behavior:

- `app/sessions/basic/page.tsx` loads the student's assigned sessions and renders the
  shared `SessionListView`.
- `app/sessions/session-list-view.tsx` renders the student cards. It already sorts
  upcoming first, computes `nextSessionId`, and shows "Next up", "Past session", dates,
  descriptions, and resource links.
- `app/sessions/page.tsx` renders the Basic/Advance track chooser for students and the
  full session list for admins. The Basic card is a `<Link>`.
- `app/admin/sessions/page.tsx` has session create/edit/delete and per-session student
  access via `StudentAccessPicker`. It currently builds `namesBySession`.
- `app/admin/students/page.tsx` lists students, invite state, access dates, assigned
  session chips, and admin actions. It currently builds `sessionsByStudent`.
- `lib/student-access.ts` exports `studentAccessIsActive()`, `studentAccessDaysRemaining()`,
  `todayInPortalTimezone()`, and `addDaysToIsoDate()`.
- `lib/validate.ts` exports `isoDate()` and `fmtDate()`.
- `app/admin/students/actions.ts` and `app/admin/materials/actions.ts` are existing
  `'use server'` modules. `app/admin/sessions/` has no actions file yet.
- `app/admin/students/replacement-invite-form.tsx` is the existing client-form pattern:
  `useActionState` + `FormButton` + inline `role="alert"` errors.
- The palette is monochrome (`app/globals.css`, `color-scheme: dark`). Completion
  styling must use white/grey, not green.

### Repo rules that apply

- Keep SQL portable between SQLite and Postgres. No casts, arrays, `to_char`, etc.
- Parameterize every value with the `sql` tagged template.
- Update **both** schema branches in `scripts/seed.mjs`.
- Every admin action starts with `await need(true)`.
- Revalidate the affected paths after mutations.
- Use `fail()` / `succeed()` only when redirecting; these new actions return
  `{ error? }` for inline display instead.
- Do not statically import `node:sqlite` in app code.
- Update the changelogs when done (see §11).

---

## 3. Data model

Add to **both** `scripts/seed.mjs` branches. The SQLite version uses `integer`; the
Postgres version uses `int` / `bigint`.

```sql
create table if not exists session_completions(
  user_id      integer not null references users(id) on delete cascade,
  session_id   integer not null references sessions(id) on delete cascade,
  completed_at integer not null,
  primary key (user_id, session_id)
);

create index if not exists session_completions_session_idx
  on session_completions(session_id);
```

Notes:

- `completed_at` stores `Date.now()` milliseconds, matching the timestamp convention in
  `login_rate_limits` and `password_setup_tokens`.
- Primary key order `(user_id, session_id)` supports the student query. The extra
  `session_id` index supports admin per-session counts and cascade deletes.
- Composite primary key makes inserts idempotent with
  `on conflict (user_id, session_id) do nothing`.
- Additive migration only. Existing local DBs get the table on `npm run seed`;
  production gets it from `vercel.json`'s build command
  (`node scripts/seed.mjs && next build`).
- `npm run seed` resets the admin password to `ADMIN_PASSWORD`; this is documented
  behavior. Stop the dev server before seeding on Windows.

---

## 4. Authorization and behavior rules

### Student action

Only `role === 'student'` may call it, and only for themselves. There is **no user id in
the form** — always use the authenticated user.

Order of checks:

1. `await need()`, then require `user.role === 'student'`.
2. Validate `session_id` is a positive integer.
3. Require active access via `studentAccessIsActive(user.access_until)`. A stale tab can
   still POST after expiry, so this must be enforced server-side.
4. Query the assignment and session date in one statement:
   ```sql
   select s.session_date
   from sessions s
   join session_access a on a.session_id = s.id
   where s.id = ${sessionId} and a.user_id = ${user.id}
   ```
   No row means the session is not assigned — reject.
5. Reject if `isoDate(row.session_date) > todayInPortalTimezone()`.
6. Insert:
   ```sql
   insert into session_completions(user_id, session_id, completed_at)
   values (${user.id}, ${sessionId}, ${Date.now()})
   on conflict (user_id, session_id) do nothing
   ```
7. `revalidatePath('/sessions/basic')` and `revalidatePath('/sessions')`.
8. Return `{}` on success, `{ error: '...' }` on failure. Do not revalidate after an
   error, so the inline message survives.

There is **no student delete/unmark path**. The insert is idempotent.

### Admin action

Starts with `await need(true)`. Accepts `user_id`, `session_id`, and `done` (`"1"` or
`"0"`).

1. Validate both ids are positive integers.
2. Require the target user to still be a student **and** still be assigned:
   ```sql
   select 1
   from session_access a
   join users u on u.id = a.user_id
   where a.session_id = ${sessionId} and a.user_id = ${userId} and u.role = 'student'
   ```
   No row means invalid target — reject.
3. If `done`, insert with `on conflict do nothing`; otherwise delete:
   ```sql
   delete from session_completions
   where user_id = ${userId} and session_id = ${sessionId}
   ```
4. **No date restriction** for admins. This is the override path for mistakes and
   marking a future/early session.
5. Revalidate `/admin/sessions`, `/admin/students`, `/sessions/basic`, `/sessions`.
6. Return `{}` or `{ error: '...' }`.

Deleting a student or session cascades the completion rows. Replacing a student's
session-access list leaves completion rows in place; they are ignored until the session
is assigned again, at which point the completion reappears (students cannot undo it; an
admin can).

---

## 5. Student UX

### Progress strip

Render below the Basic track page header, above the card grid, only for students with at
least one assigned session.

```
[=================-------]  6 of 9 sessions complete · 67%
2 past sessions still to mark.
```

Summary logic:

- `completed` = completed assigned sessions; `total` = all assigned sessions
  (including future).
- `percent = total > 0 ? Math.round((completed / total) * 100) : 0`.
- If `pastIncomplete > 0`: helper line `N past session(s) still to mark.`
- Else if `futureIncomplete > 0`: `All caught up · next session <fmtDate(nextDate)>`.
- Else: `All sessions complete`.
- If `total === 0`, hide the strip; the existing empty state handles it.
- Use `role="progressbar"` with `aria-valuemin={0}`, `aria-valuemax={100}`,
  `aria-valuenow={percent}`, and `aria-valuetext` (e.g. `6 of 9 sessions complete`).
- Use the monochrome variables. Reuse the look of `.track-progress-track` /
  `.track-progress-fill` but make the bar full-width.

### Card states

| State | Meta row | Completion control |
| --- | --- | --- |
| Completed (any date) | `Completed` pill instead of `Past session` | Static `✓ Completed` badge, no button |
| Past/today, incomplete | `Past session` (past only) | `Mark complete` button + confirmation |
| Future, incomplete | Date only | Muted `Available from <date>` hint, no button |
| Future, admin-marked | `Completed` pill | Static badge, no button |

- The completion control goes in a new footer row on the left; resource links stay on
  the right (`.student-session-links` already right-aligns).
- The "Next up" badge goes to the first **incomplete upcoming** session. If none, no
  upcoming session gets it.
- Completed cards get the `Completed` pill, not both `Completed` and `Past session`.
- The student action is insert-only, so the button **must** confirm:
  `Mark Session 5 complete? This can't be undone — ask your instructor to fix a mistake.`
  Use `FormButton`'s `confirmation` prop.
- `Available from` uses `fmtDate()`.

### Date consistency fix

`session-list-view.tsx` currently computes "today" with
`new Date().toISOString().slice(0, 10)` (UTC). Switch it to
`todayInPortalTimezone()` so the upcoming/past split matches the Asia/Kolkata access
rules. Compare ISO strings lexicographically.

### Track chooser

`app/sessions/page.tsx` student branch should show a small progress line on the Basic
card:

```
6 of 9 complete
[====------]
```

- Query once for the student, whether access is active or expired.
- Active: keep the card a `<Link>` to `/sessions/basic`.
- Expired: keep the locked card but replace/augment the description with
  `6 of 9 sessions completed`.
- If `total === 0`, show no progress line.

### Expired access

`AccessRestrictedPage` / `AccessRenewalNotice` in `app/student-access-status.tsx` may
receive optional `completed` and `total` props and render:

```
You completed 6 of 9 sessions before your access ended.
```

This is a retention nudge and costs one query. Keep the existing renewal CTA.

---

## 6. Admin UX

### Recommendation: override on `/admin/sessions`

The natural workflow is post-class attendance: "who completed Session 5?". Put the
control in the existing "Assigned to" cell.

```
4 students · 2 completed
[Manage progress ▾]

  Alice     ✓ Completed   [Undo]
  Bob       [Mark complete]
  Priya     ✓ Completed   [Undo]
```

- Use a `<details>` expander inside the table cell. The summary is a compact button-like
  control; the panel is a list of assigned students.
- Each row is a small client form with hidden `session_id`, `user_id`, and `done`
  (`"1"` / `"0"`), plus a `FormButton` labeled `Mark complete` or `Undo`.
- Show the "Manage progress" expander only when the session has assigned students.
- Long rosters: cap the panel height and scroll (`max-height`, `overflow: auto`).
- No confirmation for admin undo/mark; it is reversible.
- The Sessions page keeps the aggregate `N students · M completed` visible even when the
  panel is collapsed.
- The Students page shows `3 of 5 complete` under the assigned-session chips. It does
  **not** get a second control surface in v1.
- If product feedback prefers a per-student roster instead, the same action and form
  component can be moved into `/admin/students`; do not build both.

### Queries

Replace the existing `session_access` + name-map query with a left-joined roster:

```sql
select a.session_id, a.user_id, u.name,
       case when c.user_id is null then 0 else 1 end as completed
from session_access a
join users u on u.id = a.user_id
left join session_completions c
  on c.session_id = a.session_id and c.user_id = a.user_id
order by u.name
```

Build `studentsBySession: Map<sessionId, { id, name, completed }[]>`. Derive the counts
from the array. Convert Postgres numeric results with `Number()`.

For `/admin/students`, extend the existing access query the same way:

```sql
select a.user_id, s.id as session_id, s.session_number, s.title,
       case when c.user_id is null then 0 else 1 end as completed
from session_access a
join sessions s on s.id = a.session_id
left join session_completions c
  on c.session_id = a.session_id and c.user_id = a.user_id
order by s.session_number
```

Build `sessionsByStudent` entries with a `completed` flag. Derive `x of y complete`.
Postgres `count`/`sum` values are strings; use `Number()`.

---

## 7. Implementation order

### Step 1 — Schema

- Edit `scripts/seed.mjs`:
  - Postgres branch: add the table and index using `int` / `bigint`.
  - SQLite branch: add the table and index using `integer`.
  - Place it after `session_access` in both branches (FK targets exist).
- Run `npm run seed` locally. Do not start coding UI against an unseeded DB.

### Step 2 — Student query and action

- Edit `app/sessions/basic/page.tsx`:

```sql
select s.id, s.session_number, s.title, s.description, s.session_date,
       s.presentation_url, s.material_url,
       case when c.session_id is null then 0 else 1 end as completed
from sessions s
join session_access a on a.session_id = s.id
left join session_completions c
  on c.session_id = s.id and c.user_id = ${user.id}
where a.user_id = ${user.id}
order by s.session_number
```

Map rows so `completed` is a real boolean (`Boolean(Number(row.completed))`). Compute
`total`, `completed`, `pastIncomplete`, and the next incomplete upcoming date. Pass
these to `SessionListView` or let it compute them from the annotated rows.

- Move the access check so progress can still be read when expired: query first, then
  either render the list or `<AccessRestrictedPage ... completed total />`.
- Create `app/sessions/basic/actions.ts` with `'use server'`:

```ts
export type CompletionState = { error?: string };

export async function markSessionComplete(
  _prev: CompletionState,
  f: FormData,
): Promise<CompletionState> {
  // need(), role check, id validation, active access, assignment + date query,
  // date gate with todayInPortalTimezone(), insert on conflict do nothing,
  // revalidatePath('/sessions/basic') and '/sessions', return {} or { error }.
}
```

- Create `app/sessions/complete-session-form.tsx` (client):

```tsx
'use client';
import { useActionState } from 'react';
import { FormButton } from '@/app/form-button';
import { markSessionComplete } from './basic/actions';

export function CompleteSessionForm({ sessionId, sessionNumber }: { ... }) {
  const [result, action] = useActionState(markSessionComplete, {});
  return (
    <form action={action}>
      <input type="hidden" name="session_id" value={sessionId} />
      <FormButton
        className="btn-secondary"
        pendingLabel="Saving…"
        confirmation={`Mark Session ${sessionNumber} complete? This can't be undone — ask your instructor to fix a mistake.`}
      >
        Mark complete
      </FormButton>
      {result.error && <p role="alert" className="alert-error">{result.error}</p>}
    </form>
  );
}
```

Use `data-completion-form` on the form for the CI parser.

### Step 3 — Student UI

- Edit `app/sessions/session-list-view.tsx`:
  - Import `todayInPortalTimezone`.
  - Add the progress strip for `audience === 'student'` and `total > 0`.
  - Update `nextSessionId` to `!session.completed && isoDate(session.session_date) >= today`.
  - Add the completed pill and the footer row.
  - Render the form only when `!completed && session_date <= today`.
  - Render the muted `Available from <date>` hint for future incomplete sessions.
  - Keep admin rendering unchanged except for any shared markup.
- Edit `app/sessions/page.tsx` for the Basic card progress query:

```sql
select count(*) as total,
       sum(case when c.session_id is null then 0 else 1 end) as completed
from session_access a
left join session_completions c
  on c.session_id = a.session_id and c.user_id = a.user_id
where a.user_id = ${user.id}
```

An aggregate with no rows still returns one row; `sum` may be null. Use
`Number(row?.completed ?? 0)`.

- Edit `app/student-access-status.tsx` to accept optional progress props and render the
  expired summary.
- Add CSS to `app/globals.css`:
  - `.session-progress`, `.session-progress-head`, `.session-progress-track`,
    `.session-progress-fill` (full-width variant).
  - `.completion-form`, `.completion-badge`, `.completion-locked`.
  - `.student-session-footer` (flex, wrap, space-between).
  - `.admin-progress` / `details` summary and roster list styles.
  - Mobile rules and `@media (prefers-reduced-motion: reduce)` (disable width
    transitions).
  - Keep contrast and touch targets: buttons `min-height: 44px`.

### Step 4 — Admin action and UI

- Create `app/admin/sessions/actions.ts` with `'use server'` and
  `setStudentSessionCompletion(_prev, formData)`.
- Create `app/admin/sessions/admin-completion-form.tsx` (client) using
  `useActionState` + `FormButton`; hidden `session_id`, `user_id`, `done`.
- Edit `app/admin/sessions/page.tsx`:
  - Replace the name-map query with the left-joined roster query (§6).
  - Render `N students · M completed`.
  - Render the `<details>` roster with one form per assigned student.
  - Keep the existing Edit/Delete actions intact.
- Edit `app/admin/students/page.tsx`:
  - Extend the access query with the completion flag.
  - Show `x of y complete` under the assigned-session chips.
  - Keep the existing "No sessions assigned" state.

### Step 5 — Skeleton (optional)

`app/sessions/basic/loading.tsx` uses `SessionCardsSkeleton`. Add a progress-strip
skeleton if the layout shift is noticeable; otherwise skip.

---

## 8. Edge cases

- **Duplicate submits:** `on conflict do nothing`; safe.
- **Stale tab after expiry:** student action checks access and date again.
- **Direct POST for a future session:** action rejects; UI also hides the form.
- **Direct POST for an unassigned session:** assignment query rejects.
- **Admin marks a future session:** allowed; the student sees Completed and no button.
- **Admin unmarks:** row is deleted; the student sees the button again if the date
  allows.
- **Admin unassigns a completed session:** row remains but does not count. Reassigning
  restores the completion. Document this; admins can undo from the roster.
- **Session/student deleted:** cascade removes completions.
- **Access extended/renewed:** completions persist.
- **No assigned sessions:** hide the student progress strip; existing empty state.
- **Zero denominator:** avoid division by zero; percent is 0.
- **Postgres bigint values:** `count`/`sum` may come back as strings; convert.
- **Admin roster details after revalidation:** if the `<details>` open state resets on
  RSC update, wrap it in a small client component with `open` state. Prefer testing
  first; do not add state prematurely.

---

## 9. Tests

### Fixtures — `scripts/seed-access-check-fixtures.mjs`

- Keep the student credentials and access date (`2099-12-31`).
- Use fixed dates so the date gate is deterministic:
  - `9901` — assigned, past: `2020-01-01`, title/links unchanged.
  - `9902` — unassigned: `2020-01-02`.
  - `9903` — assigned, future: `2099-01-01`.
- Assign `9901` and `9903` to the fixture student.
- `delete from session_completions where user_id=?` before inserting assignments, so
  reruns are deterministic.
- The table exists because CI runs `npm run seed` before this script.

### `scripts/security-check.mjs`

Add a form parser:

```js
function formWith(html, marker) {
  const forms = html.match(/<form[\s\S]*?<\/form>/g) ?? [];
  return forms.find((form) => form.includes(marker)) ?? '';
}
function actionIdFrom(form) {
  return /name="(\$ACTION_ID_[a-f0-9]+)"/.exec(form)?.[1];
}
function hiddenValue(form, name) {
  const tag = new RegExp(`<input[^>]*name="${name}"[^>]*>`).exec(form)?.[0] ?? '';
  return /value="([^"]*)"/.exec(tag)?.[1];
}
```

Post the action like the login helper does: `FormData` with the action ID key (empty
value), the hidden fields, the `origin` header, and the session cookie.

Checks to add:

1. Basic page contains a completion form (`data-completion-form`) for the past session
   and shows `0 of 2 sessions complete`.
2. Student POSTs completion for `9901` → fresh GET shows `1 of 2 sessions complete` and
   a Completed state.
3. Student POSTs completion for `9903` (future) → direct DB read shows no row.
4. Student POSTs completion for `9902` (unassigned) → direct DB read shows no row.
5. Optional, if `ADMIN_USERNAME` / `ADMIN_PASSWORD` are set: admin logs in, opens
   `/admin/sessions`, posts the roster form for `9903`, DB row exists, and a student GET
   shows Completed.
6. Optional: student POSTs the admin action → no row and/or a redirect to `/sessions`.

For DB assertions, the script already runs with `--env-file=.env.local` and is CI-only
SQLite. Read the DB with `process.getBuiltinModule('node:sqlite')` and `DATABASE_URL`;
do not statically import it in app code. Accept either `integer` or string results.

Expected progress copy must match the UI exactly. Pick one string (for example
`1 of 2 sessions complete`) and assert it in both the UI and the test.

### Manual checklist

- [ ] Mark a past session complete; confirmation appears; badge replaces the button;
      reload keeps it.
- [ ] Completed card cannot be undone by the student; no form/button remains.
- [ ] Future card shows `Available from …` and no button.
- [ ] Direct POST for a future/unassigned session is rejected.
- [ ] Progress strip math and helper line correct for: no sessions, some complete,
      all past complete with future remaining, all complete.
- [ ] "Next up" skips completed sessions.
- [ ] Admin roster marks/unmarks; counts update on both admin pages and the student page.
- [ ] Admin can mark a future session complete; student sees Completed.
- [ ] Extend access → progress intact.
- [ ] Expired student: restricted page, progress summary visible, no mutation possible.
- [ ] Unassign → count drops; reassign → completion returns.
- [ ] Delete session/student → completions gone.
- [ ] Keyboard-only operation, visible focus, screen-reader labels, mobile card layout.

### Commands

```powershell
npm run seed
npm run typecheck
npm run build
npm run dev        # in another terminal
npm run smoke
npm run security-check   # CI-only, disposable SQLite fixtures
```

---

## 10. Rollout notes

- Local DBs need `npm run seed` after pulling. Without it, admin pages 500 with
  `no such table: session_completions`.
- Production is additive: the Vercel build command runs the seed before `next build`.
- Follow the Git flow: local `dev` → GitHub `dev` → PR with passing CI → `main`.
  Never run a manual production deploy.
- OneDrive can cause `.next` `EPERM` during builds. Retry once with the dev server
  stopped; if it recurs, use a non-synced working copy for the build.

---

## 11. Documentation updates

When the implementation is complete:

- `README.md`
  - Add a feature bullet: students mark assigned sessions complete and see progress;
    admins manage attendance per session.
  - Add `session_completions` to the data-model section.
  - Add completion checks to the manual verification checklist.
- `AGENTS.md`
  - Add `session_completions` to the data-model block.
  - Add the new files to the file map:
    - `app/sessions/basic/actions.ts`
    - `app/sessions/complete-session-form.tsx`
    - `app/admin/sessions/actions.ts`
    - `app/admin/sessions/admin-completion-form.tsx`
  - Note the student one-way/date-gated action and the admin override.
- `CHANGELOG.md`
  - Add a status row for progress tracking (`✅`).
  - Add a checked milestone: `Student session completion tracking`.
- `CHANGELOG.frontend.md` — full dated section (the visible feature dominates):
  - Added: progress strip, completed badge, one-way Mark complete with confirmation,
    admin attendance roster, track-card progress, expired-access progress summary.
  - Changed: next-up logic, portal-timezone date comparison.
  - Verified: commands and manual/browser checks.
- `CHANGELOG.backend.md` — one-line cross-reference to the frontend entry plus the
  schema/action facts: `session_completions`, insert-only student action, `need(true)`
  admin override, new CI checks.

Suggested section title: `## 2026-12-14 — Student session completion tracking`.

---

## 12. Follow-ups (not v1)

- Optimistic student toggle if the server round trip feels slow.
- `marked_by` / `source` columns to distinguish student self-report from admin override.
- A dedicated student progress page or CSV export.
- Search/filter on the Basic track (upcoming/past/completed).
- Certificates or a completion summary email at 100%.
- Per-session completion timestamps in the admin roster.

---

## 13. Acceptance checklist

- [x] Both seed branches create `session_completions` and the index.
- [x] Fresh and existing DBs work after `npm run seed`.
- [x] Student can mark an assigned past/today session complete exactly once.
- [x] Student cannot mark a future or unassigned session, even via direct POST.
- [x] Completed sessions show a badge and no control; "Next up" skips them.
- [x] Progress strip and helper line are correct for every state.
- [x] Basic progress uses the fixed 8-session curriculum; Advance sessions are separated.
- [x] Basic track card and expired view show progress.
- [x] Admin content can mark/unmark, including future sessions.
- [x] Students cannot invoke the admin action.
- [x] Counts agree across `/admin/sessions`, `/admin/students`, and the student view.
- [x] Renewal/extension preserves completion.
- [x] Unassign/reassign behavior is understood and documented.
- [x] `npm run typecheck`, `npm run build`, `npm run smoke`, `npm run security-check`
      pass.
- [x] README, AGENTS, CHANGELOG.md, and both changelogs are updated.

### Implementation notes

- **Follow-up (2026-12-14):** the curriculum is fixed at 8 Basic + 3 Advance sessions. The
  original plan's assigned-session denominator was replaced: `sessions.track` (default
  `basic`), `lib/tracks.ts`, and an 8-session Basic denominator now keep the tracks
  separate. The Basic page and student action only accept `basic` sessions; the admin form
  rejects a ninth Basic or fourth Advance session. Advance completion rows are retained
  but excluded from Basic progress until that track launches.
- Postgres uses `bigint` for `completed_at` (SQLite uses `integer`); no other schema
  deviation.
- The progress helper line reads `N session(s) still to mark.` rather than
  `N past session(s) still to mark.` because an incomplete session dated today is also
  markable. The card control and server action both use the same today-or-earlier gate.
- Admin forms carry `data-admin-completion-form` so the CI parser can find a specific
  roster row; student forms use `data-completion-form`.
- The admin roster query filters `u.role = 'student'` so a role change cannot expose an
  override control for a non-student assignment.
- `security-check` grew to 27 checks: student progress, past-session marking, future and
  unassigned rejection, admin roster presence, student rejection of the admin action,
  admin mark, and the student seeing the admin-marked state.
