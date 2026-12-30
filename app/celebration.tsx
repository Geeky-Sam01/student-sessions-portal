'use client';

import { useState, type ReactNode } from 'react';
import styles from './celebration.module.css';

export function Celebration({ title, message, children }: { title: string; message: string; children?: ReactNode }) {
  const [visible, setVisible] = useState(true);
  if (!visible) return null;
  return <aside className={styles.celebration} aria-label={title}>
    <div className={styles.confetti} aria-hidden="true">
      {Array.from({ length: 12 }, (_, index) => <i key={index} />)}
    </div>
    <button type="button" className={styles.close} aria-label="Dismiss celebration" onClick={() => setVisible(false)}>×</button>
    <div role="status"><h2>{title}</h2><p>{message}</p></div>
    {children}
  </aside>;
}
