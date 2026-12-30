import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
const source = readFileSync(new URL('../app/admin/materials/actions.ts', import.meta.url), 'utf8');
const match = source.match(/const updated = await sql`([\s\S]*?)`;/);
assert.ok(match, 'reorder SQL must be present');
const query = match[1].replaceAll("${direction === 'up' ? -1 : 1}", '?').replaceAll('${id}', '?');

function database(rows) {
  const db = new DatabaseSync(':memory:');
  db.exec('create table resources(id integer primary key, sort_order integer not null)');
  const insert = db.prepare('insert into resources values (?, ?)');
  for (const row of rows) insert.run(...row);
  return db;
}
function order(db) {
  return db.prepare('select id from resources order by sort_order,id').all().map((row) => row.id);
}
function move(db, id, direction) {
  return db.prepare(query).all(direction === 'up' ? -1 : 1, id);
}

test('moves resources both ways and across the ten-row page boundary', () => {
  const db = database(Array.from({ length: 12 }, (_, i) => [i + 1, i + 1]));
  move(db, 11, 'up');
  assert.deepEqual(order(db), [1,2,3,4,5,6,7,8,9,11,10,12]);
  move(db, 11, 'down');
  assert.deepEqual(order(db), [1,2,3,4,5,6,7,8,9,10,11,12]);
});

test('moves through duplicate sort positions and preserves other resources', () => {
  const db = database([[1, 5], [2, 5], [3, 5], [4, 9]]);
  move(db, 2, 'up');
  assert.deepEqual(order(db), [2,1,3,4]);
  move(db, 2, 'down');
  move(db, 2, 'down');
  assert.deepEqual(order(db), [1,3,2,4]);
});

test('reports no update when the item or its neighbor is missing', () => {
  const db = database([[1, 1], [2, 2]]);
  assert.equal(move(db, 1, 'up').length, 0);
  assert.equal(move(db, 99, 'down').length, 0);
  assert.deepEqual(order(db), [1,2]);
});

