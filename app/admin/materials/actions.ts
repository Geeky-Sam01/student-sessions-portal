'use server';

import { revalidatePath } from 'next/cache';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';

export async function reorderResource(id: number, direction: 'up' | 'down') {
  await need(true);
  if (!Number.isInteger(id) || id < 1 || (direction !== 'up' && direction !== 'down')) {
    throw new Error('Invalid resource order request.');
  }

  const updated = await sql`with ordered as materialized (
    select id, sort_order, row_number() over (order by sort_order,id) as position from resources
  ), pair as materialized (
    select source.id as current_id, source.sort_order as current_order, source.position as current_position,
      neighbor.id as neighbor_id, neighbor.sort_order as neighbor_order, neighbor.position as neighbor_position
    from ordered source join ordered neighbor on neighbor.position = source.position + ${direction === 'up' ? -1 : 1}
    where source.id = ${id}
  )
  update resources set sort_order = case
    when (select current_order = neighbor_order from pair) then case
      when id = (select current_id from pair) then (select neighbor_position from pair)
      when id = (select neighbor_id from pair) then (select current_position from pair)
      else (select position from ordered where ordered.id = resources.id) end
    when id = (select current_id from pair) then (select neighbor_order from pair)
    else (select current_order from pair) end
  where id in (select current_id from pair union all select neighbor_id from pair)
    or (select current_order = neighbor_order from pair)
  returning id`;
  if (!updated.length) throw new Error('The resource or its neighbor no longer exists.');
  revalidatePath('/resources');
}

