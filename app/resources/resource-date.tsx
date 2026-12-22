'use client';

import { ArrowDown, ArrowDownUp, ArrowUp } from 'lucide-react';

export type ResourceDateOrder = 'descending' | 'ascending' | 'none';

const formatter = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeZone: 'Asia/Kolkata',
});

export function ResourceDate({ timestamp }: { timestamp: number | string | null }) {
  if (timestamp == null) return '—';
  const date = new Date(Number(timestamp));
  return <time dateTime={date.toISOString()}>{formatter.format(date)}</time>;
}

export function sortByResourceDate<T extends { created_at: number | string | null }>(
  resources: T[],
  order: ResourceDateOrder,
) {
  if (order === 'none') return resources;
  const direction = order === 'ascending' ? 1 : -1;
  return [...resources].sort((a, b) => {
    if (a.created_at == null) return b.created_at == null ? 0 : 1;
    if (b.created_at == null) return -1;
    return direction * (Number(a.created_at) - Number(b.created_at));
  });
}

export function ResourceDateSort({ order, onChange, mobile = false }: {
  order: ResourceDateOrder;
  onChange: (order: ResourceDateOrder) => void;
  mobile?: boolean;
}) {
  const next = { none: 'descending', descending: 'ascending', ascending: 'none' } as const;
  const labels = {
    none: 'Sort by date added, newest first',
    descending: 'Sort by date added, oldest first',
    ascending: 'Restore default resource order',
  };
  const Icon = order === 'ascending' ? ArrowUp : order === 'descending' ? ArrowDown : ArrowDownUp;
  return (
    <button
      type="button"
      className={mobile ? 'btn-secondary hidden! max-[760px]:inline-flex!' : 'inline-flex items-center gap-1 hover:text-white max-[760px]:hidden'}
      aria-label={labels[order]}
      title={labels[order]}
      onClick={() => onChange(next[order])}
    >
      Date added <Icon size={14} aria-hidden="true" />
    </button>
  );
}
