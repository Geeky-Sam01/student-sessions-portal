import { neon } from '@neondatabase/serverless';

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl || !/^postgres(ql)?:\/\//i.test(databaseUrl)) {
  throw new Error('This script requires the production Neon DATABASE_URL.');
}

const sql = neon(databaseUrl);
const [demoStudent] = await sql`
  select id from users
  where username = 'student' and name = 'Demo Student' and role = 'student'
  limit 1
`;
const [demoSession] = await sql`
  select id from sessions
  where session_number = 1 and title = 'Welcome Session' and session_date = '2026-12-15'
  limit 1
`;

let otherAssignees = 0;
if (demoSession) {
  const rows = await sql`
    select count(*) as count
    from session_access a
    join users u on u.id = a.user_id
    where a.session_id = ${demoSession.id}
      and not (u.username = 'student' and u.name = 'Demo Student' and u.role = 'student')
  `;
  otherAssignees = Number(rows[0]?.count ?? 0);
}

const result = {
  demoStudentExists: Boolean(demoStudent),
  demoSessionExists: Boolean(demoSession),
  demoSessionHasOtherAssignees: otherAssignees > 0,
  cleanupRequested: process.argv.includes('--cleanup'),
  demoStudentRemoved: false,
  demoSessionRemoved: false,
  demoSessionPreservedForOtherStudents: false,
};

if (result.cleanupRequested) {
  if (demoStudent) {
    await sql`
      delete from users
      where id = ${demoStudent.id}
        and username = 'student' and name = 'Demo Student' and role = 'student'
    `;
    result.demoStudentRemoved = true;
  }

  if (demoSession) {
    if (otherAssignees > 0) {
      result.demoSessionPreservedForOtherStudents = true;
    } else {
      await sql`
        delete from sessions
        where id = ${demoSession.id}
          and session_number = 1 and title = 'Welcome Session' and session_date = '2026-12-15'
      `;
      result.demoSessionRemoved = true;
    }
  }
}

console.log(JSON.stringify(result));
