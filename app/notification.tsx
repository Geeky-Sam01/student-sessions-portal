'use client';

import { useEffect, useRef, useState } from 'react';
import Markdown from 'markdown-to-jsx/react';
import { ArrowUpRight, X } from 'lucide-react';
import styles from './notification.module.css';

type Notice = { version: string; message: string; link: string | null };

export function Banner({ message, link, close }: Omit<Notice, 'version'> & { close?: () => void }) {
  return <div className={styles.banner}>
    <div className={styles.message}>
      <Markdown options={{
        disableParsingRawHTML: true,
        disableAutoLink: true,
        overrides: {
          a: ({ children }: React.PropsWithChildren) => <span>{children}</span>,
          img: () => null,
        },
      }}>{message}</Markdown>
    </div>
    {link && <a className={styles.action} href={link} target="_blank" rel="noopener noreferrer">
      View details <ArrowUpRight size={16} aria-hidden />
    </a>}
    {close && <button type="button" className={styles.close} onClick={close} aria-label="Dismiss notification">
      <X size={20} aria-hidden />
    </button>}
  </div>;
}

export function StudentNotification() {
  const [notice, setNotice] = useState<Notice | null>(null);
  const dismissed = useRef('');
  const [error, setError] = useState(false);

  useEffect(() => {
    let controller: AbortController | undefined;
    async function refresh() {
      controller?.abort();
      if (document.hidden) return;
      const current = controller = new AbortController();
      try {
        const response = await fetch('/api/notification', { signal: current.signal, cache: 'no-store' });
        if (!response.ok) return;
        const next: Notice | null = await response.json();
        if (!current.signal.aborted && next?.version !== dismissed.current) setNotice(next);
      } catch { /* Retry on the next refresh. */ }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  async function close() {
    if (!notice) return;
    dismissed.current = notice.version;
    setNotice(null);
    setError(false);
    try {
      const response = await fetch('/api/notification', {
        method: 'POST', headers: { 'X-Notification-Version': notice.version }, keepalive: true,
      });
      if (!response.ok) throw new Error();
    } catch {
      if (dismissed.current !== notice.version) return;
      dismissed.current = '';
      setNotice(current => current ?? notice);
      setError(true);
    }
  }

  return <div aria-live="polite">
    {notice && <Banner {...notice} close={close} />}
    {notice && error && <p role="alert">Couldn’t save dismissal. Please try again.</p>}
  </div>;
}
