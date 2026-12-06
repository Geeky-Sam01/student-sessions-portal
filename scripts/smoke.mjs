// Read-only smoke test for a running dev/prod server.
// Usage: npm run smoke   (or: node scripts/smoke.mjs http://localhost:3000)
// Requires ADMIN_USERNAME / ADMIN_PASSWORD from .env.local.

const base = (process.argv[2] || process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
const origin = new URL(base).origin;
const username = process.env.ADMIN_USERNAME || 'admin';
const password = process.env.ADMIN_PASSWORD || 'admin';

let failures = 0;

function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
}

function actionId(html) {
  return /name="(\$ACTION_ID_[a-f0-9]+)"/.exec(html)?.[1];
}

function sessionCookie(response) {
  const cookies =
    typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter(Boolean);
  return cookies.map((c) => c.split(';')[0]).find((c) => c.startsWith('s=')) || '';
}

async function main() {
  const anon = await fetch(`${base}/sessions`, { redirect: 'manual' });
  check('unauthenticated /sessions redirects to /login', anon.status === 307, `status ${anon.status}`);

  const loginPage = await fetch(`${base}/login`);
  check('login page loads', loginPage.status === 200, `status ${loginPage.status}`);
  const action = actionId(await loginPage.text());
  if (!action) throw new Error('Could not find the login server action in /login HTML');

  const form = new FormData();
  form.append(action, '');
  form.append('u', username);
  form.append('p', password);
  const login = await fetch(`${base}/login`, {
    method: 'POST',
    body: form,
    redirect: 'manual',
    headers: { origin },
  });
  const cookie = sessionCookie(login);
  check(
    'admin login succeeds and sets the session cookie',
    login.status === 303 && login.headers.get('location') === '/sessions' && Boolean(cookie),
    `status ${login.status}, location ${login.headers.get('location')}`,
  );
  if (!cookie) throw new Error('No session cookie returned');

  const pages = [
    ['/sessions', 'Sessions'],
    ['/admin/sessions', 'Manage sessions'],
    ['/admin/students', 'Students'],
  ];
  for (const [path, marker] of pages) {
    const res = await fetch(`${base}${path}`, { headers: { cookie } });
    const body = await res.text();
    check(`${path} renders for an admin`, res.status === 200 && body.includes(marker), `status ${res.status}`);
  }

  const badForm = new FormData();
  badForm.append(action, '');
  badForm.append('u', username);
  badForm.append('p', `${password}-definitely-wrong`);
  const bad = await fetch(`${base}/login`, { method: 'POST', body: badForm, redirect: 'manual', headers: { origin } });
  check(
    'wrong password is rejected',
    bad.status === 303 && bad.headers.get('location') === '/login?e=1',
    `status ${bad.status}, location ${bad.headers.get('location')}`,
  );

  const notFound = await fetch(`${base}/does-not-exist`, { headers: { cookie } });
  check(
    'custom 404 page renders',
    notFound.status === 404 && (await notFound.text()).includes('Page not found'),
    `status ${notFound.status}`,
  );
}

try {
  await main();
} catch (error) {
  failures++;
  console.error(`FAIL  smoke run — ${error.message}`);
  console.error(`Is the app running at ${base}? Start it with: npm run dev`);
}

console.log(failures ? `\n${failures} smoke check(s) failed.` : '\nAll smoke checks passed.');
process.exit(failures ? 1 : 0);
