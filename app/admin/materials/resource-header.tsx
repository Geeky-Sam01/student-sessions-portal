'use client';

import { useState } from 'react';
import { ResourceForm } from './resource-form';

export function ResourceHeader({ save, initiallyOpen }: { save: (form: FormData) => void; initiallyOpen: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  return <>
    <header className="page-header">
      <div>
        <h1 className="page-title">Manage Resources</h1>
        <p className="page-subtitle">Add useful links and learning materials for all students.</p>
      </div>
      <button type="button" className="btn-primary" aria-expanded={open} aria-controls="add-resource" onClick={() => setOpen(!open)}>{open ? 'Close' : 'Add resource'}</button>
    </header>
    {open && <section id="add-resource" className="editor-panel editor-body mb-4"><h2 className="font-semibold mb-4">Add resource</h2><ResourceForm save={save} /></section>}
  </>;
}

