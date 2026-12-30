'use client';

import { useEffect, useState } from 'react';
import { Celebration } from '../celebration';
import { claimProgress } from './claim-progress';
import styles from './student-cards.module.css';

export function ProgressNotice({ track }: { track: string }) {
  const [notice, setNotice] = useState<Awaited<ReturnType<typeof claimProgress>>>();
  useEffect(() => {
    const timer = setTimeout(() => {
      void claimProgress(track).then(setNotice).catch(() => {
        // A failed progress check must never block access to the session.
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [track]);
  if (!notice) return null;
  return notice.title ? <Celebration {...notice} /> :
    <p className={styles.progressNote} role="status">{notice.message}</p>;
}
