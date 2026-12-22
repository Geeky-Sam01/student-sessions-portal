'use client';

import type { ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';
import { useFormStatus } from 'react-dom';

export function FormButton({
  children,
  pendingLabel,
  className = 'btn-primary',
  confirmation,
  iconLabel,
}: {
  children: ReactNode;
  pendingLabel: string;
  className?: string;
  confirmation?: string;
  iconLabel?: string;
}) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      className={className}
      disabled={pending}
      aria-live="polite"
      aria-label={iconLabel && (pending ? pendingLabel : iconLabel)}
      title={iconLabel}
      onClick={confirmation ? (event) => {
        if (!window.confirm(confirmation)) event.preventDefault();
      } : undefined}
    >
      <span className="btn-label-stack">
        <span className="btn-label" data-visible={!pending} aria-hidden={pending}>{children}</span>
        <span className="btn-label" data-visible={pending} aria-hidden={!pending}>
          {iconLabel ? <LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden="true" /> : pendingLabel}
        </span>
      </span>
    </button>
  );
}
