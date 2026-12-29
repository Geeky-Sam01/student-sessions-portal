// CI-only auth throttling and student access/progress checks against a disposable SQLite DB.
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { INVITE_CHECK_PASSWORD, INVITE_CHECK_TOKENS, INVITE_CHECK_USERNAME } from './invite-check-data.mjs';
import { checkStudentProfile } from './student-profile-http-check.mjs';

const base = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const origin = new URL(base).origin;
const studentUsername = process.env.SMOKE_STUDENT_USERNAME;
const studentPassword = process.env.SMOKE_STUDENT_PASSWORD;
if (!studentUsername || !studentPassword) throw new Error('Set the CI student smoke credentials.');

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
}
function actionId(html) {
  return /name="(\$ACTION_ID_[a-f0-9]+)"/.exec(html)?.[1];
}
function forms(html) {
  return html.match(/<form[\s\S]*?<\/form>/g) ?? [];
}
function formWith(html, marker) {
  return forms(html).find((form) => form.includes(marker)) ?? '';
}
function hiddenValue(form, name) {
  const tag = new RegExp(`<input[^>]*name="${name}"[^>]*>`).exec(form)?.[0] ?? '';
  return decodeHtml(/value="([^"]*)"/.exec(tag)?.[1] ?? '');
}
function decodeHtml(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
function hiddenFields(form) {
  const fields = {};
  for (const match of form.matchAll(/<input\b[^>]*>/g)) {
    const tag = match[0];
    const name = /name="([^"]*)"/.exec(tag)?.[1];
    if (!name) continue;
    fields[decodeHtml(name)] = decodeHtml(/value="([^"]*)"/.exec(tag)?.[1] ?? '');
  }
  return fields;
}
function sessionCookie(response) {
  const cookies = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : [response.headers.get('set-cookie')].filter(Boolean);
  return cookies.map((cookie) => cookie.split(';')[0]).find((cookie) => cookie.startsWith('s=')) || '';
}
async function currentLoginAction() {
  const page = await fetch(`${base}/login`);
  const id = actionId(await page.text());
  if (!id) throw new Error('Could not find the login server action.');
  return id;
}
async function postLogin(action, username, password, ip) {
  const form = new FormData();
  form.append(action, '');
  form.append('u', username);
  form.append('p', password);
  return fetch(`${base}/login`, {
    method: 'POST',
    body: form,
    redirect: 'manual',
    headers: { origin, ...(ip ? { 'x-forwarded-for': ip } : {}) },
  });
}
async function postAction(form, pathname, cookie, overrides = {}) {
  const formData = new FormData();
  for (const [name, value] of Object.entries(hiddenFields(form))) formData.append(name, value);
  for (const [name, value] of Object.entries(overrides)) formData.set(name, String(value));
  return fetch(`${base}${pathname}`, {
    method: 'POST',
    body: formData,
    redirect: 'manual',
    headers: { origin, ...(cookie ? { cookie } : {}) },
  });
}
function openDb() {
  const url = process.env.DATABASE_URL?.trim();
  if (!url || /^postgres(ql)?:\/\//i.test(url)) {
    throw new Error('Completion DB assertions require the disposable SQLite database.');
  }
  let file = url.startsWith('file:') ? url.slice('file:'.length) : url;
  if (!path.isAbsolute(file)) file = path.join(process.cwd(), file);
  const sqlite = process.getBuiltinModule('node:sqlite');
  if (!sqlite?.DatabaseSync) throw new Error('Node.js 22.5+ with node:sqlite is required.');
  const db = new sqlite.DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA foreign_keys = ON');
  return db;
}
function fixtureIds() {
  const db = openDb();
  try {
    const user = db.prepare(`select id from users where username=?`).get(studentUsername);
    const past = db.prepare(`select id from sessions where session_number=?`).get(9901);
    const unassigned = db.prepare(`select id from sessions where session_number=?`).get(9902);
    const future = db.prepare(`select id from sessions where session_number=?`).get(9903);
    const advance = db.prepare(`select id from sessions where session_number=?`).get(9904);
    if (!user || !past || !unassigned || !future || !advance) throw new Error('Missing completion fixture rows.');
    return {
      userId: Number(user.id),
      pastId: Number(past.id),
      unassignedId: Number(unassigned.id),
      futureId: Number(future.id),
      advanceId: Number(advance.id),
    };
  } finally {
    db.close();
  }
}
function hasCompletion(userId, sessionId) {
  const db = openDb();
  try {
    return Boolean(db.prepare(`select 1 from session_completions where user_id=? and session_id=?`).get(userId, sessionId));
  } finally {
    db.close();
  }
}
const tokenHash = (token) => createHash('sha256').update(token).digest('hex');
function inviteFixtureUserId() {
  const db = openDb();
  try {
    const row = db.prepare(`select id from users where username=?`).get(INVITE_CHECK_USERNAME);
    if (!row) throw new Error('Missing invite-check fixture user.');
    return Number(row.id);
  } finally {
    db.close();
  }
}
function inviteTokenRow(token) {
  const db = openDb();
  try {
    return db.prepare(`select revoked_at,used_at,token_ciphertext from password_setup_tokens where token_hash=?`).get(tokenHash(token));
  } finally {
    db.close();
  }
}
function insertReplacementInvite(userId) {
  const db = openDb();
  try {
    db.prepare(`
      insert into password_setup_tokens(token_hash,user_id,expires_at,used_at,revoked_at,token_ciphertext) values (?,?,?,null,null,null)
    `).run(tokenHash(INVITE_CHECK_TOKENS.replacement), userId, Date.now() + 60 * 60 * 1000);
  } finally {
    db.close();
  }
}
function decodeJwtPayload(jwt) {
  try {
    const parts = String(jwt ?? '').split('.');
    if (parts.length !== 3) return null;
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}
function interviewUser(userId) {
  const db = openDb();
  try {
    const row = db.prepare(`select id,access_until,ai_interview_enabled,interview_level from users where id=?`).get(userId);
    if (!row) throw new Error('Missing interview fixture user.');
    return { ...row };
  } finally {
    db.close();
  }
}
function updateInterviewUser(userId, fields) {
  const allowed = new Set(['ai_interview_enabled', 'interview_level', 'access_until']);
  const names = Object.keys(fields);
  if (!names.length) return;
  for (const name of names) if (!allowed.has(name)) throw new Error(`Unsupported interview user field: ${name}`);
  const db = openDb();
  try {
    const assignments = names.map((name) => `${name}=?`).join(',');
    const values = names.map((name) => fields[name]);
    db.prepare(`update users set ${assignments} where id=? and role='student'`).run(...values, userId);
  } finally {
    db.close();
  }
}
function interviewAttempts(userId) {
  const db = openDb();
  try {
    return db.prepare(`
      select id,student_id,level,room_name,started_at,ended_at,end_reason,duration_seconds
      from interview_attempts where student_id=? order by id
    `).all(userId).map((row) => ({ ...row }));
  } finally {
    db.close();
  }
}
function interviewAttemptById(attemptId) {
  const db = openDb();
  try {
    const row = db.prepare(`
      select id,student_id,level,room_name,started_at,ended_at,end_reason,duration_seconds
      from interview_attempts where id=?
    `).get(attemptId);
    return row ? { ...row } : null;
  } finally {
    db.close();
  }
}
function clearInterviewAttempts(userId) {
  const db = openDb();
  try {
    db.prepare(`delete from interview_attempts where student_id=?`).run(userId);
  } finally {
    db.close();
  }
}
function interviewQuestions(level) {
  const db = openDb();
  try {
    return db.prepare(`
      select id,level,phase,question,follow_ups,required,active,sort_order
      from interview_questions where level=? order by id
    `).all(level).map((row) => ({ ...row }));
  } finally {
    db.close();
  }
}
function clearInterviewQuestions(level) {
  const db = openDb();
  try {
    db.prepare(`delete from interview_questions where level=?`).run(level);
  } finally {
    db.close();
  }
}
function restoreInterviewQuestions(rows) {
  if (!rows.length) return;
  const db = openDb();
  try {
    const insert = db.prepare(`
      insert into interview_questions(id,level,phase,question,follow_ups,required,active,sort_order)
      values (?,?,?,?,?,?,?,?)
    `);
    for (const row of rows) {
      insert.run(row.id, row.level, row.phase, row.question, row.follow_ups, row.required, row.active, row.sort_order);
    }
  } finally {
    db.close();
  }
}
function insertInterviewAttempt(userId, { level = 'early_career', roomName, startedAt, endedAt = null, endReason = null, durationSeconds = 0 }) {
  const db = openDb();
  try {
    const result = db.prepare(`
      insert into interview_attempts(student_id,level,room_name,started_at,ended_at,end_reason,duration_seconds)
      values (?,?,?,?,?,?,?)
    `).run(userId, level, roomName, startedAt, endedAt, endReason, durationSeconds);
    return Number(result.lastInsertRowid);
  } finally {
    db.close();
  }
}
function closeInterviewAttempt(attemptId, endReason, endedAt = Date.now(), durationSeconds = 0) {
  const db = openDb();
  try {
    db.prepare(`
      update interview_attempts set ended_at=?,end_reason=?,duration_seconds=? where id=? and ended_at is null
    `).run(endedAt, endReason, durationSeconds, attemptId);
  } finally {
    db.close();
  }
}
async function postInterviewToken(cookie, body, workerReady = true) {
  const db = openDb();
  try {
    db.prepare(`insert into interview_worker_status(agent_name,heartbeat_at) values (?,?)
      on conflict (agent_name) do update set heartbeat_at=excluded.heartbeat_at`)
      .run('ai-interviewer', Date.now() - (workerReady ? 0 : 60_000));
  } finally {
    db.close();
  }
  const headers = { origin };
  if (cookie) headers.cookie = cookie;
  const init = { method: 'POST', redirect: 'manual', headers };
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const response = await fetch(`${base}/api/interview/token`, init);
  let json = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }
  return { response, json };
}
async function currentInviteAction() {
  const page = await fetch(`${base}/invite`);
  const id = actionId(await page.text());
  if (!id) throw new Error('Could not find the invite server action.');
  return id;
}
async function postInvite(action, token, password, ip) {
  const form = new FormData();
  form.append(action, '');
  form.append('token', token);
  form.append('password', password);
  return fetch(`${base}/invite`, {
    method: 'POST',
    body: form,
    redirect: 'manual',
    headers: { origin, ...(ip ? { 'x-forwarded-for': ip } : {}) },
  });
}

try {
  const ids = fixtureIds();
  const action = await currentLoginAction();
  const studentLogin = await postLogin(action, studentUsername, studentPassword);
  const cookie = sessionCookie(studentLogin);
  check('student login succeeds', studentLogin.status === 303 && studentLogin.headers.get('location') === '/sessions' && Boolean(cookie));

  if (cookie) {
    await checkStudentProfile({ base, origin, cookie, userId: ids.userId, openDb, check });
    const home = await fetch(`${base}/sessions`, { headers: { cookie } });
    const homeHtml = await home.text(); 
    check('student home shows Core and Advance tracks', home.status === 200 && homeHtml.includes('Core track') && homeHtml.includes('Advance track') && homeHtml.includes('Explore preview'));

    const basic = await fetch(`${base}/sessions/basic`, { headers: { cookie } });
    const html = await basic.text();
    check('student sees only assigned Basic sessions', basic.status === 200 && html.includes('Assigned access check session') && !html.includes('Unassigned access check session') && !html.includes('Advance access check session'));
    check('assigned presentation and material links render', html.includes('https://example.com/access-check-presentation') && html.includes('https://example.com/access-check-material') && !html.includes('https://example.com/advance-presentation'));
    check('shared Cal.com embed is always available', html.includes('Book next session') && html.includes('data-cal-link="samannway-sil-ai-learning-session/90min"') && !html.includes('Book appointment') && html.includes('student-session-card'));

    const completionForm = formWith(html, 'data-completion-form');
    check('student sees Basic progress and no completion form', !completionForm && html.includes('0 of 8 course sessions complete') && !html.includes('Mark complete'));

    if (completionForm) {
      const mark = await postAction(completionForm, '/sessions/basic', cookie);
      check('student can mark a past session complete', mark.status < 400 && hasCompletion(ids.userId, ids.pastId));

      const refreshed = await fetch(`${base}/sessions/basic`, { headers: { cookie } });
      const refreshedHtml = await refreshed.text();
      check('student progress updates after marking', refreshed.status === 200 && refreshedHtml.includes('1 of 8 sessions complete'));
      check('completed session no longer shows a completion form', !formWith(refreshedHtml, 'data-completion-form'));

      await postAction(completionForm, '/sessions/basic', cookie, { session_id: ids.futureId });
      check('future session completion is rejected server-side', !hasCompletion(ids.userId, ids.futureId));

      await postAction(completionForm, '/sessions/basic', cookie, { session_id: ids.unassignedId });
      check('unassigned session completion is rejected server-side', !hasCompletion(ids.userId, ids.unassignedId));

      await postAction(completionForm, '/sessions/basic', cookie, { session_id: ids.advanceId });
      check('student cannot mark an advance session complete', !hasCompletion(ids.userId, ids.advanceId));

      const adminUsername = process.env.ADMIN_USERNAME;
      const adminPassword = process.env.ADMIN_PASSWORD;
      if (adminUsername && adminPassword) {
        const adminLoginAction = await currentLoginAction();
        const adminLogin = await postLogin(adminLoginAction, adminUsername, adminPassword);
        const adminCookie = sessionCookie(adminLogin);
        check('admin login succeeds for completion checks', adminLogin.status === 303 && Boolean(adminCookie));
        if (adminCookie) {
          const adminPage = await fetch(`${base}/admin/sessions`, { headers: { cookie: adminCookie } });
          const adminHtml = await adminPage.text();
          const adminForms = forms(adminHtml).filter((form) => form.includes('data-admin-completion-form'));
          const futureForm = adminForms.find((form) => hiddenValue(form, 'session_id') === String(ids.futureId));
          const advanceForm = adminForms.find((form) => hiddenValue(form, 'session_id') === String(ids.advanceId));
          check('admin roster exposes a future-session completion form', adminPage.status === 200 && Boolean(futureForm));
          check('admin roster exposes an advance-session completion form', Boolean(advanceForm));
          if (futureForm) {
            const studentAttempt = await postAction(futureForm, '/admin/sessions', cookie);
            check('student cannot invoke the admin completion action', (studentAttempt.status === 303 || studentAttempt.status === 307) && studentAttempt.headers.get('location') === '/sessions' && !hasCompletion(ids.userId, ids.futureId));

            const adminMark = await postAction(futureForm, '/admin/sessions', adminCookie);
            check('admin can mark a future session complete', adminMark.status < 400 && hasCompletion(ids.userId, ids.futureId));

            const final = await fetch(`${base}/sessions/basic`, { headers: { cookie } });
            const finalHtml = await final.text();
            check('student sees the admin-marked future session as completed', final.status === 200 && finalHtml.includes('2 of 8 sessions complete') && finalHtml.includes('Completed'));
            check('student sees the remaining Basic curriculum sessions', final.status === 200 && finalHtml.includes('6 sessions still to be scheduled.'));
          }
          if (advanceForm) {
            const advanceMark = await postAction(advanceForm, '/admin/sessions', adminCookie);
            check('admin can mark an assigned advance session complete', advanceMark.status < 400 && hasCompletion(ids.userId, ids.advanceId));

            const isolated = await fetch(`${base}/sessions/basic`, { headers: { cookie } });
            const isolatedHtml = await isolated.text();
            check('advance completion does not affect Basic progress', isolated.status === 200 && isolatedHtml.includes('2 of 8 sessions complete') && !isolatedHtml.includes('Advance access check session'));
          }
        }
      }
    }

    for (const path of ['/admin/sessions', '/admin/students']) {
      const response = await fetch(`${base}${path}`, { headers: { cookie }, redirect: 'manual' });
      check(`student cannot access ${path}`, response.status === 307 && response.headers.get('location') === '/sessions');
    }
  }

  // Reserved documentation IPs make this deterministic on the disposable CI server.
  const pairIp = '198.51.100.20';
  const pairUsername = 'rate-check-no-account';
  let pairResponse;
  for (let attempt = 1; attempt <= 6; attempt++) {
    pairResponse = await postLogin(action, pairUsername, 'incorrect', pairIp);
    if (attempt < 6) check(`pair attempt ${attempt} returns the generic login error`, pairResponse.status === 303 && pairResponse.headers.get('location') === '/login?e=1');
  }
  check('sixth pair attempt is throttled', pairResponse?.status === 303 && pairResponse.headers.get('location') === '/login?e=1&locked=1');

  const ip = '198.51.100.21';
  for (let attempt = 1; attempt <= 30; attempt++) {
    const response = await postLogin(action, `ip-rate-check-${attempt}`, 'incorrect', ip);
    if (attempt === 30) check('IP failure threshold activates the cooldown', response.status === 303 && response.headers.get('location') === '/login?e=1&locked=1');
  }
  const ipBlocked = await postLogin(action, 'another-account', 'incorrect', ip);
  check('IP cooldown blocks further account attempts', ipBlocked.status === 303 && ipBlocked.headers.get('location') === '/login?e=1&locked=1');

  const lockedPage = await fetch(`${base}/login?e=1&locked=1`);
  check('cooldown message tells users when to retry', (await lockedPage.text()).includes('Wait 15 minutes'));

  // Invite setup: dead tokens, throttling, one-time use, and admin-reset revocation.
  const inviteAction = await currentInviteAction();
  const inviteUserId = inviteFixtureUserId();
  const expiredLocation = '/invite?error=expired';
  const invitedLocation = '/login?invited=1';

  let inviteResponse = await postInvite(inviteAction, 'invalid-token-value', INVITE_CHECK_PASSWORD, '198.51.100.40');
  check('invalid invite token is rejected', inviteResponse.status === 303 && inviteResponse.headers.get('location') === expiredLocation);

  inviteResponse = await postInvite(inviteAction, INVITE_CHECK_TOKENS.expired, INVITE_CHECK_PASSWORD, '198.51.100.41');
  check('expired invite token is rejected', inviteResponse.status === 303 && inviteResponse.headers.get('location') === expiredLocation);

  inviteResponse = await postInvite(inviteAction, INVITE_CHECK_TOKENS.used, INVITE_CHECK_PASSWORD, '198.51.100.42');
  check('already-used invite token is rejected', inviteResponse.status === 303 && inviteResponse.headers.get('location') === expiredLocation);

  const throttleIp = '198.51.100.43';
  const shortLocation = `/invite?token=${encodeURIComponent(INVITE_CHECK_TOKENS.valid)}&error=short`;
  for (let attempt = 1; attempt <= 6; attempt++) {
    inviteResponse = await postInvite(inviteAction, INVITE_CHECK_TOKENS.valid, 'short', throttleIp);
    if (attempt < 6) check(`invite attempt ${attempt} rejects a short password`, inviteResponse.status === 303 && inviteResponse.headers.get('location') === shortLocation);
  }
  check('sixth invite attempt is throttled', inviteResponse.status === 303 && inviteResponse.headers.get('location') === '/invite?error=locked');
  const lockedInvitePage = await fetch(`${base}/invite?error=locked`);
  check('invite cooldown message tells users when to retry', (await lockedInvitePage.text()).includes('Wait 15 minutes'));

  inviteResponse = await postInvite(inviteAction, INVITE_CHECK_TOKENS.valid, INVITE_CHECK_PASSWORD, '198.51.100.44');
  check('valid invite sets the student password', inviteResponse.status === 303 && inviteResponse.headers.get('location') === invitedLocation);

  const invitedLogin = await postLogin(await currentLoginAction(), INVITE_CHECK_USERNAME, INVITE_CHECK_PASSWORD, '198.51.100.45');
  check('invited student can sign in with the new password', invitedLogin.status === 303 && invitedLogin.headers.get('location') === '/sessions');

  inviteResponse = await postInvite(inviteAction, INVITE_CHECK_TOKENS.valid, 'invite-password-replay', '198.51.100.46');
  check('completed invite token cannot be replayed', inviteResponse.status === 303 && inviteResponse.headers.get('location') === expiredLocation);

  const adminUsername = process.env.ADMIN_USERNAME;
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (adminUsername && adminPassword) {
    const resetLogin = await postLogin(await currentLoginAction(), adminUsername, adminPassword);
    const resetCookie = sessionCookie(resetLogin);
    check('admin login succeeds for invite reset checks', resetLogin.status === 303 && Boolean(resetCookie));
    if (resetCookie) {
      const studentsPage = await fetch(`${base}/admin/students`, { headers: { cookie: resetCookie } });
      const studentsHtml = await studentsPage.text();
      const passwordForm = forms(studentsHtml).find((form) => form.includes('name="p"') && hiddenValue(form, 'id') === String(inviteUserId));
      check('admin students page exposes the invite fixture password form', studentsPage.status === 200 && Boolean(passwordForm));
      if (passwordForm) {
        const reset = await postAction(passwordForm, '/admin/students', resetCookie, { p: 'invite-reset-password' });
        check('admin password reset succeeds', reset.status === 303 && (reset.headers.get('location') ?? '').startsWith('/admin/students?ok='));
        const resetRow = inviteTokenRow(INVITE_CHECK_TOKENS.reset);
        check('admin password reset revokes the pending invite', Boolean(resetRow?.revoked_at) && resetRow?.used_at == null);
        check('revoked invite clears the stored token ciphertext', resetRow?.token_ciphertext == null);

        inviteResponse = await postInvite(inviteAction, INVITE_CHECK_TOKENS.reset, 'invite-password-after-reset', '198.51.100.47');
        check('pending invite cannot set a password after an admin reset', inviteResponse.status === 303 && inviteResponse.headers.get('location') === expiredLocation);

        insertReplacementInvite(inviteUserId);
        inviteResponse = await postInvite(inviteAction, INVITE_CHECK_TOKENS.replacement, 'invite-replacement-password', '198.51.100.48');
        check('fresh replacement invite still sets the password', inviteResponse.status === 303 && inviteResponse.headers.get('location') === invitedLocation);
      }
    }
  }

  // AI Interview Phase 1: gating, admin activation, token grants, caps and stale cleanup.
  {
    const anonymousToken = await postInterviewToken('', {});
    check(
      'unauthenticated POST /api/interview/token returns 401',
      anonymousToken.response.status === 401,
      `status ${anonymousToken.response.status}${anonymousToken.response.headers.get('location') ? `, location ${anonymousToken.response.headers.get('location')}` : ''}`,
    );

    if (cookie && adminUsername && adminPassword) {
      const interviewAdminLogin = await postLogin(await currentLoginAction(), adminUsername, adminPassword);
      const interviewAdminCookie = sessionCookie(interviewAdminLogin);
      check('admin login succeeds for AI Interview checks', interviewAdminLogin.status === 303 && Boolean(interviewAdminCookie));

      if (interviewAdminCookie) {
        const adminQuestionsPage = await fetch(`${base}/admin/interview-questions`, { headers: { cookie: interviewAdminCookie } });
        const adminQuestionsHtml = await adminQuestionsPage.text();
        check(
          'admin can open the interview questions page',
          adminQuestionsPage.status === 200 && /interview questions/i.test(adminQuestionsHtml),
          `status ${adminQuestionsPage.status}`,
        );
        const studentQuestionsPage = await fetch(`${base}/admin/interview-questions`, { headers: { cookie }, redirect: 'manual' });
        check(
          'student is redirected away from the interview questions page',
          studentQuestionsPage.status === 307 && (studentQuestionsPage.headers.get('location') ?? '').endsWith('/sessions'),
          `status ${studentQuestionsPage.status}`,
        );

        const interviewUserId = ids.userId;
        const originalAccessUntil = interviewUser(interviewUserId).access_until ?? '2099-12-31';
        clearInterviewAttempts(interviewUserId);
        updateInterviewUser(interviewUserId, { ai_interview_enabled: 0, interview_level: 'early_career' });
        let observedMaxSeconds = 1800;

        try {
          const trialPage = await fetch(`${base}/interview`, { headers: { cookie } });
          check('free trial is visible before activation', (await trialPage.text()).includes('Free 10-minute trial'));
          const starts = await Promise.all([postInterviewToken(cookie, {}), postInterviewToken(cookie, {})]);
          const first = starts.find(item => item.response.status === 200)?.json;
          check('only one simultaneous trial can start', first?.maxSeconds === 600 && first.wrapupSeconds === 540 &&
            starts.some(item => item.response.status === 409) && interviewAttempts(interviewUserId).length === 1);
          closeInterviewAttempt(first.attemptId, 'error');
          const retry = await postInterviewToken(cookie, {});
          check('technical failure releases the trial', retry.response.status === 200 && retry.json.maxSeconds === 600);
          closeInterviewAttempt(retry.json.attemptId, 'ended_early');
          const blocked = await postInterviewToken(cookie, { level: 'senior' });
          check('ending early uses the trial across all levels', blocked.response.status === 403 && blocked.json?.code === 'trial_used');
          const lockedPage = await fetch(`${base}/interview`, { headers: { cookie } });
          const lockedHtml = await lockedPage.text();
          check('locked start explains the upgrade', lockedHtml.includes('Advance AI Track') && lockedHtml.includes('trial-lock'));

          const anonymousInterviewPage = await fetch(`${base}/interview`, { redirect: 'manual' });
          check(
            'unauthenticated /interview redirects to /login',
            anonymousInterviewPage.status === 307 && (anonymousInterviewPage.headers.get('location') ?? '').endsWith('/login'),
            `status ${anonymousInterviewPage.status}`,
          );

          const adminToken = await postInterviewToken(interviewAdminCookie, {});
          check(
            'admin account is rejected from interview token minting as not a student',
            adminToken.response.status === 403 && adminToken.json?.code === 'not_student',
            `status ${adminToken.response.status}, code ${adminToken.json?.code ?? 'none'}`,
          );

          // Admin students page toggle: activate, verify page, deactivate, verify, re-activate.
          const adminStudents = await fetch(`${base}/admin/students`, { headers: { cookie: interviewAdminCookie } });
          const adminStudentsHtml = await adminStudents.text();
          const activateForm = formWith(adminStudentsHtml, `data-ai-interview-form="${interviewUserId}"`);
          check(
            'admin students page renders the AI Interview toggle for the fixture student',
            adminStudents.status === 200 && Boolean(activateForm),
            `status ${adminStudents.status}`,
          );
          if (activateForm) {
            check('disabled student toggle offers Activate', activateForm.includes('Activate'));
            const activateResponse = await postAction(activateForm, '/admin/students', interviewAdminCookie);
            check(
              'admin can activate AI Interview from the students page',
              activateResponse.status === 303 &&
                (activateResponse.headers.get('location') ?? '').startsWith('/admin/students?ok=') &&
                Number(interviewUser(interviewUserId).ai_interview_enabled) === 1,
              `status ${activateResponse.status}`,
            );

            const unlockedPage = await fetch(`${base}/interview`, { headers: { cookie } });
            const unlockedHtml = await unlockedPage.text();
            check(
              'active student sees the unlocked AI Interview page',
              unlockedPage.status === 200 && /start interview/i.test(unlockedHtml) && !unlockedHtml.includes('trial-lock') && /3(?:<!-- -->)? weekly left/.test(unlockedHtml),
              `status ${unlockedPage.status}`,
            );

            const refreshedAdmin = await fetch(`${base}/admin/students`, { headers: { cookie: interviewAdminCookie } });
            const deactivateForm = formWith(await refreshedAdmin.text(), `data-ai-interview-form="${interviewUserId}"`);
            check(
              'active student toggle offers Deactivate',
              refreshedAdmin.status === 200 && Boolean(deactivateForm) && deactivateForm.includes('Deactivate'),
            );
            if (deactivateForm) {
              const deactivateResponse = await postAction(deactivateForm, '/admin/students', interviewAdminCookie);
              check(
                'admin can deactivate AI Interview from the students page',
                deactivateResponse.status === 303 &&
                  Number(interviewUser(interviewUserId).ai_interview_enabled) === 0,
                `status ${deactivateResponse.status}`,
              );

              const relockedPage = await fetch(`${base}/interview`, { headers: { cookie } });
              const relockedHtml = await relockedPage.text();
              check(
                'deactivated student returns to the locked interview state',
                relockedPage.status === 200 && /locked/i.test(relockedHtml),
                `status ${relockedPage.status}`,
              );

              const preEnableAdmin = await fetch(`${base}/admin/students`, { headers: { cookie: interviewAdminCookie } });
              const enableForm = formWith(await preEnableAdmin.text(), `data-ai-interview-form="${interviewUserId}"`);
              if (enableForm) {
                const enableResponse = await postAction(enableForm, '/admin/students', interviewAdminCookie);
                check(
                  'admin can re-activate AI Interview for token checks',
                  enableResponse.status === 303 && Number(interviewUser(interviewUserId).ai_interview_enabled) === 1,
                  `status ${enableResponse.status}`,
                );
              } else {
                check('admin can re-activate AI Interview for token checks', false, 'toggle form missing after deactivation');
              }
            }
          }

          // Expired portal access blocks token minting and explains why on the page.
          updateInterviewUser(interviewUserId, { access_until: '2020-01-01' });
          try {
            const expiredToken = await postInterviewToken(cookie, {});
            check(
              'expired portal access is rejected for interview token minting',
              expiredToken.response.status === 403 && expiredToken.json?.code === 'access_expired',
              `status ${expiredToken.response.status}, code ${expiredToken.json?.code ?? 'none'}`,
            );

            const expiredPage = await fetch(`${base}/interview`, { headers: { cookie } });
            const expiredHtml = await expiredPage.text();
            check(
              'expired-access student sees the access-expired interview page',
              expiredPage.status === 200 && /expired/i.test(expiredHtml),
              `status ${expiredPage.status}`,
            );
          } finally {
            updateInterviewUser(interviewUserId, { access_until: originalAccessUntil });
          }

          clearInterviewAttempts(interviewUserId);
          const offline = await postInterviewToken(cookie, { level: 'early_career' }, false);
          if (process.env.INTERVIEW_WORKER_MODE === 'livekit-cloud') {
            check(
              'cloud mode mints a token without a worker heartbeat',
              offline.response.status === 200 && typeof offline.json?.token === 'string' && interviewAttempts(interviewUserId).length === 1,
            );
            clearInterviewAttempts(interviewUserId);
          } else {
            check(
              'stale worker heartbeat blocks token minting without creating an attempt',
              offline.response.status === 503 && offline.json?.code === 'worker_unavailable' && interviewAttempts(interviewUserId).length === 0,
            );
          }
          const invalidLevel = await postInterviewToken(cookie, { level: 'bogus' });
          check(
            'invalid interview level is rejected with invalid_level',
            invalidLevel.response.status === 400 && invalidLevel.json?.code === 'invalid_level',
            `status ${invalidLevel.response.status}, code ${invalidLevel.json?.code ?? 'none'}`,
          );
          check(
            'invalid interview level does not create an attempt or change the stored level',
            interviewAttempts(interviewUserId).length === 0 && String(interviewUser(interviewUserId).interview_level) === 'early_career',
          );

          // Interviews are admin-question driven: a level with no active questions is blocked.
          const seniorQuestions = interviewQuestions('senior');
          check('admin interview question fixtures exist for the senior level', seniorQuestions.length > 0);
          clearInterviewQuestions('senior');
          try {
            const unconfigured = await postInterviewToken(cookie, { level: 'senior' });
            check(
              'a level with no interview questions is blocked with not_configured',
              unconfigured.response.status === 503 && unconfigured.json?.code === 'not_configured',
              `status ${unconfigured.response.status}, code ${unconfigured.json?.code ?? 'none'}`,
            );
            check(
              'blocked token mint creates no attempt and does not change the stored level',
              interviewAttempts(interviewUserId).length === 0 &&
                String(interviewUser(interviewUserId).interview_level) === 'early_career',
            );
          } finally {
            restoreInterviewQuestions(seniorQuestions);
          }

          const mintStartedAt = Date.now();
          const minted = await postInterviewToken(cookie, { level: 'senior' });
          const mintedBody = minted.json ?? {};
          const expectedServerUrl = (process.env.LIVEKIT_URL ?? '').trim();
          if (Number.isInteger(mintedBody.maxSeconds) && mintedBody.maxSeconds > 0) observedMaxSeconds = mintedBody.maxSeconds;
          check(
            'enabled student with active access receives an interview JWT',
            minted.response.status === 200 && typeof mintedBody.token === 'string' && mintedBody.token.split('.').length === 3,
            `status ${minted.response.status}, code ${mintedBody.code ?? 'none'}`,
          );
          check(
            'token response includes the LiveKit URL, room, level and timing',
            Boolean(expectedServerUrl) &&
              mintedBody.serverUrl === expectedServerUrl &&
              mintedBody.level === 'senior' &&
              Number.isInteger(mintedBody.attemptId) &&
              mintedBody.attemptId > 0 &&
              typeof mintedBody.roomName === 'string' &&
              mintedBody.roomName.startsWith(`interview-${interviewUserId}-`) &&
              Number.isInteger(mintedBody.maxSeconds) &&
              mintedBody.maxSeconds >= 15 &&
              Number.isInteger(mintedBody.wrapupSeconds) &&
              mintedBody.wrapupSeconds > 0 &&
              mintedBody.wrapupSeconds < mintedBody.maxSeconds,
          );
          const mintedAttemptId = Number.isInteger(mintedBody.attemptId) ? mintedBody.attemptId : null;
          const attemptRow = mintedAttemptId ? interviewAttemptById(mintedAttemptId) : null;
          const mintedAt = Date.now();
          check(
            'token mint inserts an open interview attempt row for the student and level',
            Boolean(attemptRow) &&
              Number(attemptRow.student_id) === interviewUserId &&
              attemptRow.level === 'senior' &&
              attemptRow.room_name === mintedBody.roomName &&
              Number(attemptRow.started_at) >= mintStartedAt - 2000 &&
              Number(attemptRow.started_at) <= mintedAt + 1000 &&
              attemptRow.ended_at == null &&
              interviewAttempts(interviewUserId).length === 1,
          );
          check(
            'requested interview level is saved on the user',
            String(interviewUser(interviewUserId).interview_level) === 'senior',
          );

          const claims = decodeJwtPayload(mintedBody.token);
          const videoGrant = claims?.video ?? {};
          check(
            'interview JWT identifies the student and room with publish/subscribe grants',
            claims?.sub === `student-${interviewUserId}` &&
              videoGrant.roomJoin === true &&
              videoGrant.room === mintedBody.roomName &&
              videoGrant.canPublish === true &&
              videoGrant.canSubscribe === true &&
              videoGrant.canPublishData === true,
          );
          const roomConfig = claims?.roomConfig ?? {};
          const agents = Array.isArray(roomConfig.agents) ? roomConfig.agents : [];
          const interviewerAgent = agents.find((agent) => agent?.agentName === 'ai-interviewer');
          let agentMetadata = null;
          try {
            agentMetadata = JSON.parse(String(interviewerAgent?.metadata ?? ''));
          } catch {
            agentMetadata = null;
          }
          check(
            'interview JWT dispatches the ai-interviewer agent with attempt metadata',
            roomConfig.name === mintedBody.roomName &&
              Boolean(interviewerAgent) &&
              Number(agentMetadata?.attemptId) === mintedAttemptId &&
              Number(agentMetadata?.studentId) === interviewUserId &&
              agentMetadata?.level === 'senior' &&
              Number(agentMetadata?.maxDurationSeconds) === observedMaxSeconds &&
              Number(agentMetadata?.wrapupSeconds) === mintedBody.wrapupSeconds,
          );
          const issuedAt = Number(claims?.iat ?? claims?.nbf);
          const expiresAt = Number(claims?.exp);
          const expectedTtl = observedMaxSeconds + 600;
          check(
            'interview JWT lifetime matches the interview window plus reconnection grace',
            Number.isFinite(issuedAt) &&
              Number.isFinite(expiresAt) &&
              Math.abs(expiresAt - issuedAt - expectedTtl) <= 5 &&
              expiresAt > Math.floor(Date.now() / 1000),
            `ttl ${Number.isFinite(expiresAt) && Number.isFinite(issuedAt) ? expiresAt - issuedAt : 'n/a'}s, expected ${expectedTtl}s`,
          );

          const duplicate = await postInterviewToken(cookie, {});
          check(
            'second token request while an attempt is open returns 409 in_progress',
            duplicate.response.status === 409 && duplicate.json?.code === 'in_progress',
            `status ${duplicate.response.status}, code ${duplicate.json?.code ?? 'none'}`,
          );
          check(
            'in-progress rejection does not insert another attempt',
            interviewAttempts(interviewUserId).length === 1,
          );

          // Close the first attempt and add two countable attempts inside the 7-day window.
          if (mintedAttemptId) closeInterviewAttempt(mintedAttemptId, 'completed', Date.now(), 120);
          const capNow = Date.now();
          insertInterviewAttempt(interviewUserId, {
            roomName: `interview-check-cap-${randomUUID()}`,
            startedAt: capNow - 3 * 60 * 60 * 1000,
            endedAt: capNow - 3 * 60 * 60 * 1000 + 60_000,
            endReason: 'completed',
            durationSeconds: 60,
          });
          insertInterviewAttempt(interviewUserId, {
            roomName: `interview-check-cap-${randomUUID()}`,
            startedAt: capNow - 2 * 60 * 60 * 1000,
            endedAt: capNow - 2 * 60 * 60 * 1000 + 70_000,
            endReason: 'completed',
            durationSeconds: 70,
          });
          const capped = await postInterviewToken(cookie, {});
          check(
            'weekly cap rejects a fourth countable attempt with weekly_cap',
            capped.response.status === 429 &&
              capped.json?.code === 'weekly_cap' &&
              Number(capped.json?.cap) === 3 &&
              Number(capped.json?.used) === 3 &&
              typeof capped.json?.resetsAt === 'string' &&
              Number.isFinite(Date.parse(capped.json.resetsAt)),
            `status ${capped.response.status}, code ${capped.json?.code ?? 'none'}`,
          );
          check('weekly cap rejection does not insert an attempt', interviewAttempts(interviewUserId).length === 3);

          // Error-ended attempts (and attempts older than the 7-day window) must not consume the cap.
          clearInterviewAttempts(interviewUserId);
          const exemptNow = Date.now();
          const oldStartedAt = exemptNow - 8 * 24 * 60 * 60 * 1000;
          insertInterviewAttempt(interviewUserId, {
            roomName: `interview-check-old-${randomUUID()}`,
            startedAt: oldStartedAt,
            endedAt: oldStartedAt + 60_000,
            endReason: 'completed',
            durationSeconds: 60,
          });
          for (let index = 0; index < 3; index++) {
            const startedAt = exemptNow - (index + 1) * 60 * 60 * 1000;
            insertInterviewAttempt(interviewUserId, {
              roomName: `interview-check-error-${randomUUID()}`,
              startedAt,
              endedAt: startedAt + 10_000,
              endReason: 'error',
              durationSeconds: 10,
            });
          }
          // Omit the optional request body here so the stored interview level is used.
          const afterErrors = await postInterviewToken(cookie);
          const openAfterErrors = interviewAttempts(interviewUserId).filter((row) => row.ended_at == null);
          check(
            'error-ended and out-of-window attempts do not consume the weekly cap (and body is optional)',
            afterErrors.response.status === 200 &&
              typeof afterErrors.json?.token === 'string' &&
              openAfterErrors.length === 1 &&
              Number(openAfterErrors[0].id) === Number(afterErrors.json?.attemptId),
            `status ${afterErrors.response.status}, code ${afterErrors.json?.code ?? 'none'}`,
          );

          // An attempt that never reached the worker is auto-closed after the short startup window.
          clearInterviewAttempts(interviewUserId);
          const staleStartedAt = Date.now() - 61_000;
          const staleAttemptId = insertInterviewAttempt(interviewUserId, {
            roomName: `interview-check-stale-${randomUUID()}`,
            startedAt: staleStartedAt,
            endedAt: null,
            endReason: null,
          });
          const afterStale = await postInterviewToken(cookie, {});
          const staleRow = interviewAttemptById(staleAttemptId);
          const staleReplacement = Number.isInteger(afterStale.json?.attemptId) ? interviewAttemptById(afterStale.json.attemptId) : null;
          const openAfterStale = interviewAttempts(interviewUserId).filter((row) => row.ended_at == null);
          check(
            'unclaimed open attempt is auto-closed after startup timeout and superseded',
            afterStale.response.status === 200 &&
              staleRow?.end_reason === 'error' &&
              staleRow?.ended_at != null &&
              Number(staleRow.ended_at) >= staleStartedAt &&
              Number(staleRow.duration_seconds) > 0 &&
              Boolean(staleReplacement) &&
              Number(staleReplacement.id) !== staleAttemptId &&
              staleReplacement.ended_at == null &&
              openAfterStale.length === 1,
            `status ${afterStale.response.status}, code ${afterStale.json?.code ?? 'none'}`,
          );
        } finally {
          clearInterviewAttempts(interviewUserId);
          updateInterviewUser(interviewUserId, {
            ai_interview_enabled: 0,
            interview_level: 'early_career',
            access_until: originalAccessUntil,
          });
        }
      }
    }
  }
} catch (error) {
  failures++;
  console.error(`FAIL  security check — ${error.message}`);
}

console.log(failures ? `\n${failures} security check(s) failed.` : '\nAll security checks passed.');
process.exit(failures ? 1 : 0);
