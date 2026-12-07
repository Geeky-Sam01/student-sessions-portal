'use client';

import { useEffect, useRef, type ReactNode } from 'react';

export function SessionGrid({ children }: { children: ReactNode }) {
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!grid.current || !('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.setAttribute('data-revealed', '');
        observer.unobserve(entry.target);
      }
    });

    for (const card of Array.from(grid.current.children)) {
      if (card.getBoundingClientRect().top >= window.innerHeight) observer.observe(card);
    }

    return () => observer.disconnect();
  }, [children]);

  return <div ref={grid} className="session-grid">{children}</div>;
}
