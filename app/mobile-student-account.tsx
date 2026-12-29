'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, UserRound } from 'lucide-react';
import { LogoutButton } from './logout-button';
import { usePathname } from 'next/navigation';

export function MobileStudentAccount({ name, logoutAction, children, desktop = false }: {
  name: string;
  logoutAction: () => void;
  children: React.ReactNode;
  desktop?: boolean;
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

  const panelId = desktop ? 'desktop-account-panel' : 'mobile-account-panel';
  return <div className={desktop ? 'desktop-student-account' : 'mobile-student-account'} ref={root}>
    <button ref={trigger} type="button" className={desktop ? 'desktop-account-trigger' : 'mobile-account-trigger'} aria-label="Account"
      data-tour="account" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
      <UserRound size={17} strokeWidth={1.8} aria-hidden="true" />
      {desktop && <><span className="account-info"><span className="account-name">{name}</span><span className="account-role">Student account</span></span><ChevronDown size={15} aria-hidden="true" /></>}
    </button>
    <div id={panelId} className={desktop ? 'desktop-account-panel' : 'mobile-account-panel'} hidden={!open}>
      <strong>{name}</strong>
      <span className="mobile-account-role">Student account</span>
      {children}
      <LogoutButton action={logoutAction} />
    </div>
  </div>;
}
