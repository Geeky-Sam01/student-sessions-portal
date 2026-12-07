// CI-only auth throttling and student access-isolation checks against a disposable SQLite DB.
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

try {
  const action = await currentLoginAction();
  const studentLogin = await postLogin(action, studentUsername, studentPassword);
  const cookie = sessionCookie(studentLogin);
  check('student login succeeds', studentLogin.status === 303 && studentLogin.headers.get('location') === '/sessions' && Boolean(cookie));

  if (cookie) {
    const home = await fetch(`${base}/sessions`, { headers: { cookie } });
    const homeHtml = await home.text();
    check('student home shows Basic and Advance tracks', home.status === 200 && homeHtml.includes('Basic track') && homeHtml.includes('Advance track') && homeHtml.includes('Coming soon'));

    const basic = await fetch(`${base}/sessions/basic`, { headers: { cookie } });
    const html = await basic.text();
    check('student sees only assigned sessions', basic.status === 200 && html.includes('Assigned access check session') && !html.includes('Unassigned access check session'));
    check('assigned presentation and material links render', html.includes('https://example.com/access-check-presentation') && html.includes('https://example.com/access-check-material'));
    check('shared Cal.com embed is always available', html.includes('Book next session') && html.includes('data-cal-link="samannway-sil-ai-learning-session/90min"') && !html.includes('Book appointment') && html.includes('student-session-card'));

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
