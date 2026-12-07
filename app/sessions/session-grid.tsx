'use client';

import { useEffect, useRef, type ReactNode } from 'react';

export function SessionGrid({ children }: { children: ReactNode }) {
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!grid.current || !('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const cards = Array.from(grid.current.children);
    const observer = new IntersectionObserver((entries) => {
      let stagger = 0;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        if (!entry.target.hasAttribute('data-reveal-pending')) continue;
        entry.target.removeAttribute('data-reveal-pending');
        entry.target.setAttribute('data-revealed', String(Math.min(stagger, 3)));
        stagger++;
      }
    }, { rootMargin: '0px 0px 64px 0px' });

    for (const card of cards) {
      if (card.hasAttribute('data-revealed') || card.getBoundingClientRect().top < window.innerHeight) continue;
      card.setAttribute('data-reveal-pending', '');
      observer.observe(card);
    }

    return () => {
      observer.disconnect();
      for (const card of cards) card.removeAttribute('data-reveal-pending');
    };
  }, [children]);

  return (
    <div ref={grid} className="session-grid" onFocus={(event) => {
      const card = event.target.closest('.session-card');
      card?.removeAttribute('data-reveal-pending');
      card?.removeAttribute('data-revealed');
    }}>
      {children}
    </div>
  );
}
