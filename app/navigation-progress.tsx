'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';

export function NavigationProgress() {
  const pathname = usePathname();
  const [active, setActive] = useState(false);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setActive(false);
    if (timeout.current) clearTimeout(timeout.current);
    timeout.current = null;
  }, [pathname]);

  useEffect(() => {
    function startNavigation(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest('a[href]');
      if (!(link instanceof HTMLAnchorElement) || link.target || link.hasAttribute('download')) return;
      const destination = new URL(link.href, window.location.href);
      if (destination.origin !== window.location.origin || destination.pathname === window.location.pathname) return;
      setActive(true);
      if (timeout.current) clearTimeout(timeout.current);
      timeout.current = setTimeout(() => setActive(false), 8000);
    }
    document.addEventListener('click', startNavigation, true);
    return () => {
      document.removeEventListener('click', startNavigation, true);
      if (timeout.current) clearTimeout(timeout.current);
    };
  }, []);

  return <div className={`navigation-progress${active ? ' is-active' : ''}`} role={active ? 'status' : undefined} aria-label={active ? 'Loading page' : undefined}><span /></div>;
}
