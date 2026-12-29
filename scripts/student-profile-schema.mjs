// Shared by the seed and the additive migration. Existing users default to no popup.
const columns = [
  ['learning_level', 'text'],
  ['learning_goals', 'text'],
  ['learning_topics', 'text'],
  ['student_onboarding_pending', 'integer not null default 0'],
];

export async function addStudentProfilePostgres(sql) {
  for (const [name, type] of columns) {
    await sql.query(`alter table users add column if not exists ${name} ${type}`);
  }
}

export function addStudentProfileSqlite(db) {
  const existing = new Set(db.prepare('pragma table_info(users)').all().map((column) => column.name));
  for (const [name, type] of columns) {
    if (!existing.has(name)) db.exec(`alter table users add column ${name} ${type}`);
  }
}
