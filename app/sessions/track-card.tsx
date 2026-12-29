import type { ReactNode } from 'react';
import styles from './track-card.module.css';

export function TrackRing({ percent, label }: { percent: number; label: string }) {
  const value = Math.max(0, Math.min(100, Math.round(percent)));
  const circumference = 2 * Math.PI * 20;
  return <span className={styles.ring} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <circle className={styles.ringTrack} cx="24" cy="24" r="20" />
      {value > 0 && <circle className={styles.ringFill} cx="24" cy="24" r="20" strokeDasharray={`${circumference * value / 100} ${circumference}`} />}
    </svg>
    <span aria-hidden="true">{value}%</span>
  </span>;
}

export function TrackCardContent({ icon, kicker, title, description, mobileDescription, indicator, footer }: {
  icon: ReactNode;
  kicker: string;
  title: string;
  description: string;
  mobileDescription?: string;
  indicator?: ReactNode;
  footer: ReactNode;
}) {
  return <>
    <span className={styles.header}>
      <span className={styles.icon} aria-hidden="true">{icon}</span>
      <span className={styles.kicker}>{kicker}</span>
      {indicator}
    </span>
    <span className={styles.body}>
      <span className={styles.title}>{title}</span>
      <span className={styles.description}>
        {mobileDescription ? <><span className={styles.fullDescription}>{description}</span><span className={styles.mobileDescription}>{mobileDescription}</span></> : description}
      </span>
    </span>
    <span className={styles.footer}>{footer}</span>
  </>;
}

export function TrackSegments({ completed, total }: { completed: number; total: number }) {
  const count = Math.max(0, Math.min(completed, total));
  return <span className={styles.details}>
    <span>{`${count} of ${total} sessions complete`}</span>
    <span className={styles.segments} aria-hidden="true">
      {Array.from({ length: total }, (_, index) => <span key={index} className={index < count ? styles.segmentComplete : undefined} />)}
    </span>
  </span>;
}

export { styles as trackCardStyles };
