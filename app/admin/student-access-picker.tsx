'use client';

import { useState } from 'react';

type Student = { id: number | string; name: string };

export function StudentAccessPicker({ students, selectedIds }: { students: Student[]; selectedIds: number[] }) {
  const [selected, setSelected] = useState(() => new Set(selectedIds));

  return (
    <fieldset className="student-picker">
      <legend>Visible to</legend>
      {students.length === 0 ? (
        <p className="field-help">Add a student account before assigning session access.</p>
      ) : (
        <>
          <p className={selected.size ? 'field-help' : 'field-help assignment-warning'} aria-live="polite">
            {selected.size
              ? `Visible to ${selected.size} ${selected.size === 1 ? 'student' : 'students'}.`
              : 'No students selected. Students will not see this session.'}
          </p>
          <div className="student-checks">
            {students.map((student) => {
              const id = Number(student.id);
              return (
                <label key={id} className="student-check">
                  <input
                    type="checkbox"
                    name="st"
                    value={id}
                    checked={selected.has(id)}
                    onChange={(event) => setSelected((current) => {
                      const next = new Set(current);
                      if (event.target.checked) next.add(id);
                      else next.delete(id);
                      return next;
                    })}
                  />
                  <span className="wrap-anywhere">{student.name}</span>
                </label>
              );
            })}
          </div>
        </>
      )}
    </fieldset>
  );
}
