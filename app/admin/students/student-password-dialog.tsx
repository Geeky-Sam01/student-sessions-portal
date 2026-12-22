'use client';

import { useId, useRef, type ReactNode } from 'react';
import { KeyRound, X } from 'lucide-react';
import styles from './student-table.module.css';

export function StudentPasswordDialog({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  return (
    <div>
      <button type="button" className={`btn-secondary ${styles.iconButton}`} aria-label="Change password"
        title="Change password" onClick={() => dialog.current?.showModal()}>
        <KeyRound size={16} aria-hidden="true" />
      </button>
      <dialog ref={dialog} className={styles.passwordDialog} aria-labelledby={titleId}
        onSubmit={() => dialog.current?.close()}>
        <div className="modal-panel">
          <header className="modal-head">
            <h2 id={titleId}>Change password</h2>
            <button type="button" className="modal-close" aria-label="Close change password"
              onClick={() => dialog.current?.close()}>
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <div className="modal-body">{children}</div>
        </div>
      </dialog>
    </div>
  );
}
