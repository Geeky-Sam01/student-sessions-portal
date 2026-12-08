'use server';

import { revalidatePath } from 'next/cache';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';

export async function reorderResource(id: number, direction: 'up' | 'down') {
  await need(true);
  if (!Number.isInteger(id) || id < 1 || (direction !== 'up' && direction !== 'down')) {
    throw new Error('Invalid resource order request.');
  }

  const rows = await sql`select id,sort_order from resources order by sort_order,id`;
  const index = rows.findIndex((row) => Number(row.id) === id);
  const other = index + (direction === 'up' ? -1 : 1);
  if (index < 0 || other < 0 || other >= rows.length) return;

  const current = rows[index];
  const neighbor = rows[other];
  const neighborId = Number(neighbor.id);
  await sql`update resources set sort_order=case when id=${id} then ${neighbor.sort_order} when id=${neighborId} then ${current.sort_order} else sort_order end where id=${id} or id=${neighborId}`;
  revalidatePath('/resources');
}
