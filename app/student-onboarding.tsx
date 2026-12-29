'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { saveLearningProfile, skipLearningProfile } from './student-profile-actions';
import type { LearningProfile } from '@/lib/student-profile-types';
import styles from './student-onboarding.module.css';

const emptyProfile: LearningProfile = { level: '', goals: '', topics: '' };

function Modal({ children, onDismiss, titleId, tour = false }: {
  children: ReactNode; onDismiss: () => void; titleId: string; tour?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return <dialog ref={ref} className={tour ? styles.tourDialog : styles.dialog}
    aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); onDismiss(); }}>
    {children}
  </dialog>;
}

export function LearningProfileForm({ initial = emptyProfile, onSaved, onSkip }: {
  initial?: LearningProfile; onSaved: () => void; onSkip?: () => void;
}) {
  const [profile, setProfile] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  async function submit(skip = false) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.set('level', profile.level);
      form.set('goals', profile.goals);
      form.set('topics', profile.topics);
      const result = skip ? await skipLearningProfile() : await saveLearningProfile(form);
      if (!result.ok) setError(result.error || 'Could not save your profile.');
      else if (skip) onSkip?.();
      else onSaved();
    } catch {
      setError('Could not save your changes. Please try again.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return <form className={styles.form} onSubmit={(event) => { event.preventDefault(); void submit(); }}>
    <label>Current skill level
      <select value={profile.level} onChange={(e) => setProfile({ ...profile, level: e.target.value })}>
        <option value="">Select a level</option>
        <option>Beginner</option><option>Intermediate</option><option>Advanced</option>
      </select>
    </label>
    <label>Learning goals
      <textarea maxLength={1000} rows={3} placeholder="What would you like to achieve?"
        value={profile.goals} onChange={(e) => setProfile({ ...profile, goals: e.target.value })} />
    </label>
    <label>Preferred topics
      <textarea maxLength={1000} rows={2} placeholder="Which topics interest you?"
        value={profile.topics} onChange={(e) => setProfile({ ...profile, topics: e.target.value })} />
    </label>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    <div className={styles.actions}>
      {onSkip && <button type="button" data-skip-profile className={styles.secondary} disabled={busy} onClick={() => void submit(true)}>Skip</button>}
      <button type="submit" className={styles.primary} disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
    </div>
  </form>;
}

const steps = [
  { title: 'Tracks and sessions', target: 'tracks', text: 'Open Tracks to explore your learning sessions, view materials, and mark your work complete.' },
  { title: 'Resources', target: 'resources', text: 'Resources brings shared learning materials together. Access depends on your active student access period.' },
  { title: 'AI Interview', target: 'interview', text: 'Practice interview questions with the AI interviewer. Availability depends on your access and interview activation.' },
  { title: 'Progress', target: 'progress', text: 'Visit Progress to see your session completion and learning progress.' },
  { title: 'Account and profile', target: 'profile', text: 'Open your learning profile to update your optional goals, skill level, and topics. Only you can view this profile.' },
  { title: 'Access dates', target: 'access', text: 'Your account shows your access dates. When access ends, the portal explains how to request an extension.' },
];

export function TourDialog({ onClose }: { onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const [position, setPosition] = useState<{ rect: DOMRect; left: number; top: number } | null>(null);
  const step = steps[index];
  useEffect(() => {
    function measure() {
      const targets = document.querySelectorAll<HTMLElement>(`[data-tour="${step.target}"]`);
      const rect = Array.from(targets).map((target) => target.getBoundingClientRect()).find((box) => box.width > 0 && box.height > 0);
      if (window.innerWidth <= 680 || !rect || !rect.width || !rect.height ||
          rect.right + 350 > window.innerWidth || rect.bottom < 0 || rect.top > window.innerHeight) {
        setPosition(null);
        return;
      }
      setPosition({ rect, left: rect.right + 14, top: Math.max(12, Math.min(rect.top, window.innerHeight - 280)) });
    }
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => { window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [step.target]);
  const cardStyle = position ? { '--tour-left': `${position.left}px`, '--tour-top': `${position.top}px` } as CSSProperties : undefined;
  return <Modal onDismiss={onClose} titleId="student-tour-title" tour>
    {position && <div aria-hidden="true" className={styles.highlight} style={{
      left: position.rect.left, top: position.rect.top, width: position.rect.width, height: position.rect.height,
    }} />}
    <section className={`${styles.tourCard} ${position ? styles.anchored : ''}`} style={cardStyle}>
      <p className={styles.eyebrow}>Platform tour · {index + 1} of {steps.length}</p>
      <h2 id="student-tour-title">{step.title}</h2>
      <p>{step.text}</p>
      <div className={styles.actions}>
        <button type="button" className={styles.secondary} onClick={onClose}>Exit</button>
        <button type="button" className={styles.secondary} disabled={index === 0} onClick={() => setIndex(index - 1)}>Back</button>
        <button type="button" className={styles.primary} onClick={() => index === steps.length - 1 ? onClose() : setIndex(index + 1)}>
          {index === steps.length - 1 ? 'Finish' : 'Next'}
        </button>
      </div>
    </section>
  </Modal>;
}

export function StudentOnboarding({ pending }: { pending: boolean }) {
  const [stage, setStage] = useState<'profile' | 'offer' | 'tour' | 'closed'>(pending ? 'profile' : 'closed');
  const profileRef = useRef<HTMLDivElement>(null);
  if (stage === 'profile') return <Modal titleId="learning-profile-title" onDismiss={() => {
    profileRef.current?.querySelector<HTMLButtonElement>('[data-skip-profile]')?.click();
  }}>
    <div className={styles.card} ref={profileRef}>
      <p className={styles.eyebrow}>Welcome to Sam’s Classroom</p>
      <h2 id="learning-profile-title">Your learning profile</h2>
      <p>These fields are optional and private. You can update them later from your profile.</p>
      <LearningProfileForm onSaved={() => setStage('offer')} onSkip={() => setStage('offer')} />
    </div>
  </Modal>;
  if (stage === 'offer') return <Modal titleId="tour-offer-title" onDismiss={() => setStage('closed')}>
    <div className={styles.card}>
      <h2 id="tour-offer-title">Take a platform tour?</h2>
      <p>Explore the main features. You can also start the tour anytime from Help.</p>
      <div className={styles.actions}>
        <button className={styles.secondary} onClick={() => setStage('closed')}>Maybe later</button>
        <button className={styles.primary} onClick={() => setStage('tour')}>Start tour</button>
      </div>
    </div>
  </Modal>;
  if (stage === 'tour') return <TourDialog onClose={() => setStage('closed')} />;
  return null;
}

export function TourLauncher() {
  const [open, setOpen] = useState(false);
  return <><button type="button" className={styles.primary} onClick={() => setOpen(true)}>Start platform tour</button>
    {open && <TourDialog onClose={() => setOpen(false)} />}</>;
}
