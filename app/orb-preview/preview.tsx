'use client';

import { useState } from 'react';
import { MayaOrb, type MayaOrbState } from '../interview/maya-orb';
import styles from './preview.module.css';

const OPTIONS: ReadonlyArray<{
  key: MayaOrbState;
  label: string;
  title: string;
  description: string;
  detail: string;
}> = [
  {
    key: 'idle',
    label: 'Idle',
    title: 'Maya is ready',
    description: 'A calm violet presence, breathing slowly while it waits for the conversation to begin.',
    detail: 'Idle · soft plasma drift, quiet halo, no waveform.',
  },
  {
    key: 'maya',
    label: 'Maya speaking',
    title: 'Maya is speaking',
    description: 'The orb wakes up in brighter violet and magenta. Its halo widens, rings radiate outward, and the waveform rides the energy of her voice.',
    detail: 'Maya’s voice · driven by her remote audio track and live speaker events.',
  },
  {
    key: 'you',
    label: 'You speaking',
    title: 'You’re speaking',
    description: 'The orb cools to aqua and cyan. Its aura tightens, rings draw inward, and the wave follows your microphone so you can see that your answer is being heard.',
    detail: 'Your voice · driven by local speaker events and microphone energy.',
  },
  {
    key: 'muted',
    label: 'Muted',
    title: 'Microphone muted',
    description: 'The orb dims and settles behind a compact mute badge while Maya stays present and listening.',
    detail: 'Muted · the orb rests until Maya speaks or you unmute.',
  },
  {
    key: 'disabled',
    label: 'Disabled',
    title: 'Interview paused',
    description: 'The orb fades back and holds still while the interview is reconnecting, ending, or out of time.',
    detail: 'Disabled · reconnect, ending, or time-up states.',
  },
];

export function OrbPreview() {
  const [state, setState] = useState<MayaOrbState>('idle');
  const active = OPTIONS.find((option) => option.key === state) ?? OPTIONS[0];

  return (
    <div className={styles.page}>
      <section className={styles.card} aria-labelledby="orb-preview-title">
        <header className={styles.topline}>
          <span className={styles.kicker}>Maya · Orb preview</span>
          <span className={styles.localTag}>Local only</span>
        </header>

        <div className={styles.grid}>
          <div className={styles.stage}>
            <div className={styles.orbFrame}>
              <MayaOrb state={state} size="fill" />
            </div>
          </div>

          <div className={styles.panel} data-state={state} aria-live="polite">
            <span className={styles.eyebrow}>Voice presence</span>
            <div className={styles.statusRow}>
              <span className={styles.statusDot} aria-hidden="true" />
              <h1 id="orb-preview-title" className={styles.title}>{active.title}</h1>
            </div>
            <p className={styles.description}>{active.description}</p>
            <p className={styles.detail}>{active.detail}</p>

            <div className={styles.controls} role="group" aria-label="Preview orb state">
              {OPTIONS.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  className={styles.button}
                  data-state={option.key}
                  aria-pressed={state === option.key}
                  onClick={() => setState(option.key)}
                >
                  <span className={styles.swatch} aria-hidden="true" />
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <footer className={styles.legend}>
          <span><i className={styles.legendMaya} aria-hidden="true" />Violet responds to Maya</span>
          <span><i className={styles.legendYou} aria-hidden="true" />Aqua responds to you</span>
          <span className={styles.legendNote}>No audio connects in this preview; live interviews feed real microphone and Maya audio into the orb when available, with this same voice envelope as fallback.</span>
        </footer>
      </section>
    </div>
  );
}
