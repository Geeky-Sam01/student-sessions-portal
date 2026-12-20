// CI-only auth throttling and student access/progress checks against a disposable SQLite DB.
import path from 'node:path';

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

try {
  const ids = fixtureIds();
  const action = await currentLoginAction();
  const studentLogin = await postLogin(action, studentUsername, studentPassword);
  const cookie = sessionCookie(studentLogin);
  check('student login succeeds', studentLogin.status === 303 && studentLogin.headers.get('location') === '/sessions' && Boolean(cookie));

  if (cookie) {
    const home = await fetch(`${base}/sessions`, { headers: { cookie } });
    const homeHtml = await home.text(); 
    check('student home shows Basic and Advance tracks', home.status === 200 && homeHtml.includes('Basic track') && homeHtml.includes('Advance track') && homeHtml.includes('Explore preview'));

    const basic = await fetch(`${base}/sessions/basic`, { headers: { cookie } });
    const html = await basic.text();
    check('student sees only assigned Basic sessions', basic.status === 200 && html.includes('Assigned access check session') && !html.includes('Unassigned access check session') && !html.includes('Advance access check session'));
    check('assigned presentation and material links render', html.includes('https://example.com/access-check-presentation') && html.includes('https://example.com/access-check-material') && !html.includes('https://example.com/advance-presentation'));
    check('shared Cal.com embed is always available', html.includes('Book next session') && html.includes('data-cal-link="samannway-sil-ai-learning-session/90min"') && !html.includes('Book appointment') && html.includes('student-session-card'));

    const completionForm = formWith(html, 'data-completion-form');
    check('student sees overall progress and no completion form', !completionForm && html.includes('0 of 11 course sessions complete') && !html.includes('Mark complete'));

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
} catch (error) {
  failures++;
  console.error(`FAIL  security check — ${error.message}`);
}

console.log(failures ? `\n${failures} security check(s) failed.` : '\nAll security checks passed.');
process.exit(failures ? 1 : 0);
