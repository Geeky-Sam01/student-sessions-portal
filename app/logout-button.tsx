'use client';

import { useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { LogOut } from 'lucide-react';

function LogoutSubmitButton() {
  const { pending } = useFormStatus();
  return <button type="submit" className="btn-primary" disabled={pending} aria-live="polite">
    {pending ? 'Logging out…' : 'Yes, log out'}
  </button>;
}

export function LogoutButton({ action }: { action: () => void }) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return <>
    <button type="button" className="logout-btn" title="Log out" onClick={() => setOpen(true)}>
      <LogOut size={15} aria-hidden="true" />
      <span>Log out</span>
    </button>
    <dialog ref={dialogRef} className="logout-dialog" aria-labelledby="logout-dialog-title"
      onClose={() => setOpen(false)} onCancel={() => setOpen(false)}
      onClick={(event) => { if (event.target === dialogRef.current) setOpen(false); }}>
      <div className="logout-dialog-content">
        <h2 id="logout-dialog-title">Log out?</h2>
        <p>Are you sure you want to log out of Sam&apos;s Classroom?</p>
        <div className="logout-dialog-actions">
          <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>No, stay</button>
          <form action={action}><LogoutSubmitButton /></form>
        </div>
      </div>
    </dialog>
  </>;
}
