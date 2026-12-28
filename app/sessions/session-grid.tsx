'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export function SessionGrid({ children }: { children: ReactNode }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });

  const updateEdges = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const start = track.scrollLeft <= 1;
    const end = track.scrollLeft + track.clientWidth >= track.scrollWidth - 1;
    setEdges((previous) => previous.start === start && previous.end === end ? previous : { start, end });
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    updateEdges();
    const observer = new ResizeObserver(updateEdges);
    observer.observe(track);
    track.addEventListener('scroll', updateEdges, { passive: true });
    return () => {
      observer.disconnect();
      track.removeEventListener('scroll', updateEdges);
    };
  }, [updateEdges, children]);

  function scrollCards(direction: -1 | 1) {
    const track = trackRef.current;
    const card = track?.firstElementChild;
    if (!track || !(card instanceof HTMLElement)) return;
    const gap = Number.parseFloat(getComputedStyle(track).columnGap) || 0;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    track.scrollBy({ left: direction * (card.getBoundingClientRect().width + gap), behavior: reducedMotion ? 'instant' : 'smooth' });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      scrollCards(event.key === 'ArrowLeft' ? -1 : 1);
    }
  }

  return (
    <section className="session-carousel" aria-label="Session cards">
      {(!edges.start || !edges.end) && (
        <div className="session-carousel-controls" aria-label="Scroll session cards">
          <button type="button" aria-label="Previous sessions" disabled={edges.start} onClick={() => scrollCards(-1)}><ChevronLeft size={19} aria-hidden="true" /></button>
          <button type="button" aria-label="Next sessions" disabled={edges.end} onClick={() => scrollCards(1)}><ChevronRight size={19} aria-hidden="true" /></button>
        </div>
      )}
      <div ref={trackRef} className="session-carousel-track" role="group" tabIndex={0} onKeyDown={handleKeyDown} aria-label="Scrollable session cards">
        {children}
      </div>
    </section>
  );
}
