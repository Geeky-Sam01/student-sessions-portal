'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { saveLearningProfile, skipLearningProfile } from './student-profile-actions';
import type { LearningProfile } from '@/lib/student-profile-types';
import styles from './student-onboarding.module.css';
import { Celebration } from './celebration';
import { CalBookingButton } from './sessions/cal-booking-button';

const emptyProfile: LearningProfile = { level: '', goals: '', topics: '' };

function Modal({ children, onDismiss, titleId }: {
  children: ReactNode; onDismiss: () => void; titleId: string;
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
  return <dialog ref={ref} className={styles.dialog}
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
  { route: '/sessions', target: 'tracks', title: 'Tracks navigation', text: 'Tracks is where you find your courses and sessions. This navigation button takes you back here anytime.' },
  { route: '/sessions', target: 'tracks-content', title: 'Open your track', text: 'Use the Core track card to open your sessions. Advance unlocks as you complete Core.' },
  { route: '/resources', target: 'resources', title: 'Resources navigation', text: 'Resources collects the materials shared with students. Access requires an active student access period.' },
  { route: '/resources', target: 'resources-content', title: 'Find resources', text: 'Search the resource library here. If your access has ended, this page explains how to renew it.' },
  { route: '/interview', target: 'interview', title: 'AI Interview navigation', text: 'Open AI Interview to practice with Maya. Availability depends on your access and interview activation.' },
  { route: '/interview', target: 'interview-content', title: 'Interview setup', text: 'This area shows the interview setup or explains why an interview is unavailable. Starting an interview is always your choice.' },
  { route: '/progress', target: 'progress', title: 'Progress navigation', text: 'Use Progress to check your learning activity at any time.' },
  { route: '/progress', target: 'progress-content', title: 'Your progress', text: 'This summary shows how many sessions you have completed. The page also includes milestones and a topic checklist.' },
  { route: '/sessions', target: 'account', title: 'Account menu', text: 'Select the account icon to find Help, your learning profile, and Log out.' },
  { route: '/profile', target: 'profile-content', title: 'Private learning profile', text: 'Update your optional skill level, goals, and topics here. Only you can view this profile.' },
  { route: '/sessions', target: 'access', title: 'Access dates', text: 'Your account shows your access dates. On a phone, open the account menu to see them.' },
] as const;

export function TourDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const [index, setIndex] = useState(0);
  const [position, setPosition] = useState<{ x: number; y: number; width: number; height: number; left: number; top: number } | null>(null);
  const card = useRef<HTMLElement>(null);
  const pendingRoute = useRef<string | null>(null);
  const currentIndex = useRef(index);
  currentIndex.current = index;
  const step = steps[index];

  function goTo(next: number) {
    const route = steps[next].route;
    setPosition(null);
    setIndex(next);
    if (pathname !== route) {
      pendingRoute.current = route;
      router.push(route);
    } else pendingRoute.current = null;
  }

  useEffect(() => {
    if (pathname !== steps[0].route) {
      pendingRoute.current = steps[0].route;
      router.push(steps[0].route);
    }
    // Start the tour on Tracks even when launched from Help.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (pendingRoute.current) {
      if (pathname === pendingRoute.current) pendingRoute.current = null;
      return;
    }
    if (pathname === steps[currentIndex.current].route) return;
    const next = steps.findIndex((item) => item.route === pathname);
    if (next >= 0) setIndex(next);
    else onClose();
  }, [pathname, onClose]);

  useEffect(() => {
    let frame = 0;
    let scrolled = false;
    function measure() {
      if (pathname !== step.route) { setPosition(null); return; }
      const find = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector))
        .find((element) => { const box = element.getBoundingClientRect(); return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden'; });
      const target = find(`[data-tour="${step.target}"]`)
        ?? (step.target === 'access' ? find('[data-tour="account"]') : undefined)
        ?? (step.target === 'resources' ? find('[data-tour="resources-content"]') : undefined)
        ?? find('main h1, main h2');
      if (!target) { setPosition(null); return; }
      if (!scrolled && step.target.endsWith('-content')) {
        scrolled = true;
        target.scrollIntoView({ block: 'center', behavior: 'auto' });
      }
      const rect = target.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= window.innerHeight) { setPosition(null); return; }
      const width = Math.min(rect.width, window.innerWidth - Math.max(0, rect.left));
      const height = Math.min(rect.height, window.innerHeight - Math.max(0, rect.top));
      const x = Math.max(0, rect.left), y = Math.max(0, rect.top);
      const cardWidth = card.current?.offsetWidth || 340;
      const cardHeight = card.current?.offsetHeight || 220;
      const left = x + width + 16 + cardWidth <= window.innerWidth
        ? x + width + 16 : Math.max(12, Math.min(x, window.innerWidth - cardWidth - 12));
      const top = left === x + width + 16
        ? Math.max(12, Math.min(y, window.innerHeight - cardHeight - 12))
        : y + height + 16 + cardHeight <= window.innerHeight ? y + height + 16 : Math.max(12, y - cardHeight - 16);
      const next = { x, y, width, height, left, top };
      setPosition((old) => old && Object.keys(next).every((key) => old[key] === next[key]) ? old : next);
    }
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    measure();
    const observer = new MutationObserver(schedule);
    const main = document.querySelector('main');
    if (main) observer.observe(main, { childList: true, subtree: true });
    const resize = new ResizeObserver(schedule);
    if (card.current) resize.observe(card.current);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    return () => {
      cancelAnimationFrame(frame); observer.disconnect(); resize.disconnect();
      window.removeEventListener('resize', schedule); window.removeEventListener('scroll', schedule, true);
    };
  }, [step, pathname]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) { if (event.key === 'Escape') onClose(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const cardStyle = position ? { left: position.left, top: position.top } as CSSProperties : undefined;
  return <div className={styles.tourLayer}>
    {position && <div aria-hidden="true" className={styles.spotlight} style={{
      left: position.x, top: position.y, width: position.width, height: position.height,
    }} />}
    <aside ref={card} role="region" aria-labelledby="student-tour-title" className={styles.tourCard} style={cardStyle}>
      <p className={styles.eyebrow}>Platform tour · {index + 1} of {steps.length}</p>
      <h2 id="student-tour-title">{step.title}</h2>
      <p>{step.text}</p>
      <div className={styles.actions}>
        <button type="button" className={styles.secondary} onClick={onClose}>Exit</button>
        <button type="button" className={styles.secondary} disabled={index === 0 || pathname !== step.route} onClick={() => goTo(index - 1)}>Back</button>
        <button type="button" className={styles.primary} disabled={pathname !== step.route} onClick={() => index === steps.length - 1 ? onClose() : goTo(index + 1)}>
          {index === steps.length - 1 ? 'Finish' : 'Next'}
        </button>
      </div>
    </aside>
  </div>;
}

export function StudentOnboarding({ pending }: { pending: boolean }) {
  const pathname = usePathname();
  const [stage, setStage] = useState<'profile' | 'offer' | 'tour' | 'celebration' | 'closed'>(pending ? 'profile' : 'closed');
  const profileRef = useRef<HTMLDivElement>(null);
  const initialFlow = useRef(pending);
  const finish = () => {
    const celebrate = initialFlow.current;
    initialFlow.current = false;
    setStage(celebrate ? 'celebration' : 'closed');
  };
  useEffect(() => {
    const start = () => { initialFlow.current = false; setStage('tour'); };
    window.addEventListener('student-tour-start', start);
    return () => window.removeEventListener('student-tour-start', start);
  }, []);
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
  if (stage === 'offer') return <Modal titleId="tour-offer-title" onDismiss={finish}>
    <div className={styles.card}>
      <h2 id="tour-offer-title">Take a platform tour?</h2>
      <p>Explore the main features. You can also start the tour anytime from Help.</p>
      <div className={styles.actions}>
        <button className={styles.secondary} onClick={finish}>Maybe later</button>
        <button className={styles.primary} onClick={() => setStage('tour')}>Start tour</button>
      </div>
    </div>
  </Modal>;
  if (stage === 'tour') return <TourDialog onClose={finish} />;
  if (stage === 'celebration' && pathname === '/sessions') {
    return <Celebration title="Welcome to Sam’s Classroom" message="You’re all set. We’re glad you’re here!" />;
  }
  if (stage === 'celebration') return <Celebration title="Welcome to Sam’s Classroom" message="You’re all set to begin. Book your first session when you’re ready, or explore at your own pace.">
    <CalBookingButton label="Book your first session" />
    <p className={styles.reassurance}>Already booked? You’re all set.</p>
  </Celebration>;
  return null;
}

export function TourLauncher() {
  return <button type="button" className={styles.primary}
    onClick={() => window.dispatchEvent(new Event('student-tour-start'))}>Start platform tour</button>;
}
