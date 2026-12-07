'use client';

import type { ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

export function FormButton({
  children,
  pendingLabel,
  className = 'btn-primary',
  confirmation,
}: {
  children: ReactNode;
  pendingLabel: string;
  className?: string;
  confirmation?: string;
}) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      className={className}
      disabled={pending}
      aria-live="polite"
      onClick={confirmation ? (event) => {
        if (!window.confirm(confirmation)) event.preventDefault();
      } : undefined}
    >
      <span className="btn-label-stack">
        <span className="btn-label" data-visible={!pending} aria-hidden={pending}>{children}</span>
        <span className="btn-label" data-visible={pending} aria-hidden={!pending}>{pendingLabel}</span>
      </span>
    </button>
  );
}
