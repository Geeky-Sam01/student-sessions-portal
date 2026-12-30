'use server';

import { revalidatePath } from 'next/cache';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';

export async function reorderResource(id: number, direction: 'up' | 'down') {
  await need(true);
  if (!Number.isInteger(id) || id < 1 || (direction !== 'up' && direction !== 'down')) {
    throw new Error('Invalid resource order request.');
  }

  await sql`with ordered as materialized (
    select id, sort_order, row_number() over (order by sort_order,id) as position from resources
  ), pair as materialized (
    select source.id as current_id, source.sort_order as current_order,
      neighbor.id as neighbor_id, neighbor.sort_order as neighbor_order
    from ordered source join ordered neighbor on neighbor.position = source.position + ${direction === 'up' ? -1 : 1}
    where source.id = ${id}
  )
  update resources set sort_order = case
    when id = (select current_id from pair) then (select neighbor_order from pair)
    else (select current_order from pair) end
  where id in (select current_id from pair union all select neighbor_id from pair)`;
  revalidatePath('/resources');
}

