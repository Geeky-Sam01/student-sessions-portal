'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { studentAccessIsActive } from '@/lib/student-access';

export function MobilePageSwipe({ accessUntil }: { accessUntil?: unknown }) {
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    const routes = ['/sessions', ...(studentAccessIsActive(accessUntil) ? ['/resources'] : []), '/interview', '/progress'];
    const index = routes.indexOf(pathname);
    if (index < 0) return;
    // Swipe navigation uses the router directly, so warm the adjacent pages in full.
    if (window.matchMedia('(max-width: 680px)').matches) {
      for (const destination of [routes[index - 1], routes[index + 1]]) {
        if (destination) router.prefetch(destination, { kind: 'full' });
      }
    }
    let start: { x: number; y: number } | null = null;
    function onStart(event: TouchEvent) {
      const target = event.target;
      if (event.touches.length !== 1 || document.querySelector('dialog[open]') ||
        !(target instanceof Element) || !target.closest('.portal-main') ||
        target.closest('input, textarea, select, button, a, [contenteditable], [data-no-page-swipe]')) {
        start = null;
        return;
      }
      start = { x: event.touches[0].clientX, y: event.touches[0].clientY };
    }
    function onEnd(event: TouchEvent) {
      if (!start || !event.changedTouches.length) return;
      const dx = event.changedTouches[0].clientX - start.x;
      const dy = event.changedTouches[0].clientY - start.y;
      start = null;
      if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
      const destination = routes[index + (dx < 0 ? 1 : -1)];
      if (destination) router.push(destination);
    }
    function cancel() { start = null; }
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchend', onEnd, { passive: true });
    document.addEventListener('touchcancel', cancel);
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', cancel);
    };
  }, [pathname, router, accessUntil]);
  return null;
}
