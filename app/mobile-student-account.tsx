'use client';

import { useEffect, useRef, useState } from 'react';
import { UserRound } from 'lucide-react';
import { LogoutButton } from './logout-button';
import { usePathname } from 'next/navigation';

export function MobileStudentAccount({ name, logoutAction, children }: {
  name: string;
  logoutAction: () => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && !root.current?.querySelector('dialog[open]')) {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return <div className="mobile-student-account" ref={root}>
    <button ref={trigger} type="button" className="mobile-account-trigger" aria-label="Account"
      aria-expanded={open} aria-controls="mobile-account-panel" onClick={() => setOpen(!open)}>
      <UserRound size={17} strokeWidth={1.8} aria-hidden="true" />
    </button>
    <div id="mobile-account-panel" className="mobile-account-panel" hidden={!open}>
      <strong>{name}</strong>
      <span className="mobile-account-role">Student account</span>
      {children}
      <LogoutButton action={logoutAction} />
    </div>
  </div>;
}
