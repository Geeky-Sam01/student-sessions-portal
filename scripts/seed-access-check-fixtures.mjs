// Test-only student/session fixture. Run only against the disposable CI SQLite DB.
import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { INVITE_CHECK_TOKENS, INVITE_CHECK_USERNAME } from './invite-check-data.mjs';

const url = process.env.DATABASE_URL?.trim();
if (process.env.CI !== 'true') throw new Error('Access-check fixtures may only run in CI.');
if (!url || /^postgres(ql)?:\/\//i.test(url)) {
  throw new Error('Access-check fixtures require the disposable SQLite CI database.');
}

let file = url.startsWith('file:') ? url.slice('file:'.length) : url;
if (!path.isAbsolute(file)) file = path.join(process.cwd(), file);
const sqlite = process.getBuiltinModule('node:sqlite');
if (!sqlite?.DatabaseSync) throw new Error('Node.js 22.5+ with node:sqlite is required.');

const db = new sqlite.DatabaseSync(file);
db.exec('PRAGMA foreign_keys = ON');
db.exec('delete from login_rate_limits');
const passwordHash = await bcrypt.hash('ci-student-password', 4);
const onboardedAt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());
db.prepare(`
  insert into users(username,name,password_hash,role,onboarded_at,access_until) values (?,?,?,'student',?,'2099-12-31')
  on conflict(username) do update set name=excluded.name,password_hash=excluded.password_hash,role='student',
    onboarded_at=excluded.onboarded_at,access_until=excluded.access_until
`).run('access-check-student', 'Access Check Student', passwordHash, onboardedAt);
const user = db.prepare(`select id from users where username=?`).get('access-check-student');

const saveSession = db.prepare(`
  insert into sessions(session_number,track,title,session_date,presentation_url,material_url)
  values (?,?,?,?,?,?)
  on conflict(session_number) do update set track=excluded.track,title=excluded.title,session_date=excluded.session_date,
    presentation_url=excluded.presentation_url,material_url=excluded.material_url
`);
saveSession.run(9901, 'basic', 'Assigned access check session', '2020-01-01', 'https://example.com/access-check-presentation', 'https://example.com/access-check-material');
saveSession.run(9902, 'basic', 'Unassigned access check session', '2020-01-02', 'https://example.com/unassigned-presentation', 'https://example.com/unassigned-material');
saveSession.run(9903, 'basic', 'Future access check session', '2099-01-01', null, null);
saveSession.run(9904, 'advance', 'Advance access check session', '2020-01-03', 'https://example.com/advance-presentation', null);
const assigned = db.prepare(`select id from sessions where session_number=?`).get(9901);
const unassigned = db.prepare(`select id from sessions where session_number=?`).get(9902);
const future = db.prepare(`select id from sessions where session_number=?`).get(9903);
const advance = db.prepare(`select id from sessions where session_number=?`).get(9904);
db.prepare(`delete from session_completions where user_id=?`).run(user.id);
db.prepare(`delete from session_access where user_id=? and session_id in (?,?,?,?)`).run(user.id, assigned.id, unassigned.id, future.id, advance.id);
db.prepare(`insert into session_access(session_id,user_id) values (?,?) on conflict do nothing`).run(assigned.id, user.id);
db.prepare(`insert into session_access(session_id,user_id) values (?,?) on conflict do nothing`).run(future.id, user.id);
db.prepare(`insert into session_access(session_id,user_id) values (?,?) on conflict do nothing`).run(advance.id, user.id);

// Invite-flow fixture student with valid, expired, already-used and admin-reset tokens.
const tokenHash = (token) => createHash('sha256').update(token).digest('hex');
const invitePlaceholderHash = await bcrypt.hash('ci-invite-placeholder', 4);
db.prepare(`
  insert into users(username,name,password_hash,role,onboarded_at,access_until) values (?,?,?,'student',null,null)
  on conflict(username) do update set name=excluded.name,password_hash=excluded.password_hash,role='student',
    onboarded_at=null,access_until=null
`).run(INVITE_CHECK_USERNAME, 'Invite Check Student', invitePlaceholderHash);
const inviteUser = db.prepare(`select id from users where username=?`).get(INVITE_CHECK_USERNAME);
db.prepare(`delete from password_setup_tokens where user_id=?`).run(inviteUser.id);
const now = Date.now();
const insertInvite = db.prepare(`
  insert into password_setup_tokens(token_hash,user_id,expires_at,used_at,revoked_at,token_ciphertext) values (?,?,?,?,?,?)
`);
insertInvite.run(tokenHash(INVITE_CHECK_TOKENS.valid), inviteUser.id, now + 60 * 60 * 1000, null, null, null);
insertInvite.run(tokenHash(INVITE_CHECK_TOKENS.expired), inviteUser.id, now - 60 * 60 * 1000, null, null, null);
insertInvite.run(tokenHash(INVITE_CHECK_TOKENS.used), inviteUser.id, now + 60 * 60 * 1000, now - 60 * 1000, null, null);
insertInvite.run(tokenHash(INVITE_CHECK_TOKENS.reset), inviteUser.id, now + 60 * 60 * 1000, null, null, 'ci-ciphertext-placeholder');
db.close();
console.log('Seeded the isolated student access-check fixture.');
