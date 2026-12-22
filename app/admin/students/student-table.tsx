'use client';

import { useState, type ReactNode } from 'react';
import { ArrowDown, ArrowDownUp, ArrowUp } from 'lucide-react';
import styles from './student-table.module.css';

const columns = [
  { key: 'student', label: 'Student' },
  { key: 'access', label: 'Access & invite' },
  { key: 'lastLogin', label: 'Last login' },
  { key: 'interview', label: 'AI Interview' },
  { key: 'waitlist', label: 'Advance wait-list' },
  { key: 'sessions', label: 'Sessions' },
] as const;

type Column = (typeof columns)[number]['key'];
export type StudentRow = {
  id: number;
  name: string;
  sortValues: Record<Column, number | string | null>;
  content: ReactNode;
};

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function StudentTable({ rows }: { rows: StudentRow[] }) {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ column: 'student' as Column, descending: false });
  const query = search.trim().toLowerCase().replace(/^@/, '');
  const visibleRows = rows.filter(({ name, sortValues }) => (
    `${name} ${sortValues.student}`.toLowerCase().includes(query)
  )).sort((a, b) => {
    const first = a.sortValues[sort.column];
    const second = b.sortValues[sort.column];
    if (first === null) return second === null ? 0 : 1;
    if (second === null) return -1;
    const order = typeof first === 'number' && typeof second === 'number'
      ? first - second
      : collator.compare(String(first), String(second));
    return sort.descending ? -order : order;
  });

  function sortBy(column: Column) {
    setSort((current) => ({ column, descending: current.column === column && !current.descending }));
  }

  return (
    <section className="grid gap-3" aria-label="Students table">
      <div className={styles.controls}>
        <label className="field-label">
          Search students
          <input className="field-input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or username" />
        </label>
        <div className={styles.mobileSort}>
          <label className="field-label">
            Sort by
            <select className="field-input" value={sort.column} onChange={(event) => {
              const column = columns.find(({ key }) => key === event.target.value);
              if (column) sortBy(column.key);
            }}>
              {columns.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <button type="button" className="btn-secondary" onClick={() => sortBy(sort.column)}
            aria-label={`Sort ${sort.descending ? 'ascending' : 'descending'}`}>
            {sort.descending ? <ArrowDown size={16} aria-hidden="true" /> : <ArrowUp size={16} aria-hidden="true" />}
          </button>
        </div>
      </div>
      <div className="table-panel" role="region" aria-label="Student list" tabIndex={0}>
        <table className="data-table student-table">
          <thead>
            <tr>
              {columns.map(({ key, label }) => {
                const active = sort.column === key;
                const Icon = active ? (sort.descending ? ArrowDown : ArrowUp) : ArrowDownUp;
                return (
                  <th key={key} scope="col" aria-sort={active ? (sort.descending ? 'descending' : 'ascending') : undefined}>
                    <span className={styles.mobileColumnLabel}>{label}</span>
                    <button type="button" className={styles.sortButton} onClick={() => sortBy(key)}>
                      {label} <Icon size={14} aria-hidden="true" />
                    </button>
                  </th>
                );
              })}
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>{visibleRows.map(({ id, content }) => <tr key={id}>{content}</tr>)}</tbody>
        </table>
        {visibleRows.length === 0 && (
          <p role="status" className="muted px-4 py-6">
            {rows.length ? 'No students match your search.' : 'No students yet. Use the form above to add the first one.'}
          </p>
        )}
      </div>
    </section>
  );
}
