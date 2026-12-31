'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './new-year-greeting.module.css';

function Fireworks() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let dispose: (() => void) | undefined;
    let cancelled = false;
    void import('./new-year-fireworks').then(({ startFireworks }) => {
      if (!cancelled) dispose = startFireworks(element);
    }).catch(() => { /* The greeting remains usable without WebGL. */ });
    return () => { cancelled = true; dispose?.(); };
  }, []);
  return <canvas ref={canvas} className={styles.canvas} aria-hidden="true" />;
}

export function NewYearGreeting({ studentId, onComplete }: { studentId: string; onComplete: () => void }) {
  const [visible, setVisible] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const key = `new-year-2027-dismissed-${studentId}`;

  useEffect(() => {
    try {
      if (localStorage.getItem(key) === 'yes') {
        onComplete();
        return;
      }
    } catch { /* Storage can be unavailable. */ }
    setVisible(true);
  }, [key, onComplete]);

  useEffect(() => {
    if (!visible) return;
    const element = dialog.current;
    const previous = document.activeElement as HTMLElement | null;
    element?.showModal();
    return () => { element?.close(); if (previous?.isConnected) previous.focus(); };
  }, [visible]);

  function dismiss() {
    try { localStorage.setItem(key, 'yes'); } catch { /* Dismiss for this visit if storage is unavailable. */ }
    dialog.current?.close();
    setVisible(false);
    onComplete();
  }

  if (!visible) return null;
  return <dialog ref={dialog} className={styles.dialog} aria-labelledby="new-year-title" onCancel={(event) => { event.preventDefault(); dismiss(); }}>
    <div className={styles.scene}>
      <button className={styles.close} onClick={dismiss} aria-label="Close New Year greeting">×</button>
      <div className={styles.hero}>
        <Fireworks />
        <div className={styles.heroContent}>
          <div className={styles.eyebrow}>A new chapter awaits</div>
          <div className={styles.year} aria-label="2027">{'2027'.split('').map((digit, i) => <span key={i} style={{ animationDelay: `${i * 0.12}s` }}>{digit}</span>)}</div>
          <div className={styles.heroCaption}>Make it yours</div>
        </div>
      </div>
      <div className={styles.card}>
        <div className={styles.badge}><span aria-hidden="true">✦</span> A little celebration for you</div>
        <h1 id="new-year-title" className={styles.title}>Happy New Year!</h1>
        <p className={styles.message}>Here's to bold goals, little breakthroughs, and everything you'll discover along the way. We can't wait to see what you do.</p>
        <p className={styles.signature}>Cheering you on, <strong>Sam's Classroom</strong></p>
        <button className={styles.button} onClick={dismiss}>Let's make it a great year <span aria-hidden="true">→</span></button>
      </div>
    </div>
  </dialog>;
}
