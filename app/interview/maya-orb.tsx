'use client';

import { useEffect, useId, useRef } from 'react';
import { MicOff } from 'lucide-react';
import styles from './maya-orb.module.css';

export type MayaOrbState = 'idle' | 'maya' | 'you' | 'muted' | 'disabled';
export type MayaOrbVoice = 'maya' | 'you';

export type MayaOrbLiveAudio = {
  enabled: boolean;
  /** Returns Maya's remote track or the student's microphone for the active voice. */
  trackFor: (voice: MayaOrbVoice) => MediaStreamTrack | null | undefined;
};

type MayaOrbProps = {
  state: MayaOrbState;
  /** `stage` sizes the orb for the call layout; `fill` fills its parent. */
  size?: 'stage' | 'fill';
  live?: MayaOrbLiveAudio;
  className?: string;
};

const BAR_COUNT = 9;

function syntheticLevel(seconds: number, seed: number) {
  const cadence = 0.5 + 0.5 * Math.sin(seconds * 5.1 + seed);
  const flutter = 0.5 + 0.5 * Math.sin(seconds * 9.7 + seed * 2.3 + Math.sin(seconds * 2.7) * 1.4);
  const phrase = Math.pow(0.5 + 0.5 * Math.sin(seconds * 1.65 + seed * 0.7), 0.7);
  return Math.min(0.95, 0.12 + phrase * (0.26 + cadence * 0.42 + flutter * 0.34));
}

/**
 * Maya's luminous orb. Idle, muted and disabled states are pure CSS so the
 * home card stays light. During a live interview, `live` feeds microphone or
 * remote waveform energy into the same orb; the preview omits `live` and uses
 * the synthetic voice envelope instead.
 */
export function MayaOrb({ state, size = 'stage', live, className }: MayaOrbProps) {
  const root = useRef<HTMLDivElement>(null);
  const wave = useRef<HTMLSpanElement>(null);
  const rawId = useId();
  const id = `maya-orb-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const propsRef = useRef({ state, live });
  propsRef.current = { state, live };
  const voiceActive = state === 'maya' || state === 'you';

  useEffect(() => {
    const orb = root.current;
    const waveElement = wave.current;
    if (!orb || !waveElement || !voiceActive) return;
    const bars = Array.from(waveElement.children) as HTMLElement[];

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      bars.forEach((bar, index) => {
        const center = 1 - Math.abs(index - (BAR_COUNT - 1) / 2) / 6;
        bar.style.transform = `scaleY(${(0.2 + center * 0.52).toFixed(3)})`;
      });
      return () => {
        bars.forEach((bar) => { bar.style.transform = ''; });
      };
    }

    const start = performance.now();
    let context: AudioContext | undefined;
    let source: MediaStreamAudioSourceNode | undefined;
    let analyser: AnalyserNode | undefined;
    let track: MediaStreamTrack | undefined;
    let frame = 0;
    let smooth = 0;
    const samples = new Float32Array(256);

    function disconnectAnalyser() {
      source?.disconnect();
      analyser?.disconnect();
      source = undefined;
      analyser = undefined;
      track = undefined;
    }

    function draw(now: number) {
      const { state: currentState, live: currentLive } = propsRef.current;
      const talking = currentState === 'maya' || currentState === 'you';
      const wanted = currentLive?.enabled && talking
        ? currentLive.trackFor(currentState)
        : undefined;
      const usable = wanted && wanted.readyState === 'live' ? wanted : undefined;
      if (usable !== track) {
        disconnectAnalyser();
        track = usable;
        if (track) {
          try {
            context ??= new AudioContext();
            if (context.state === 'suspended') void context.resume().catch(() => undefined);
            analyser = context.createAnalyser();
            analyser.fftSize = 256;
            source = context.createMediaStreamSource(new MediaStream([track]));
            source.connect(analyser);
          } catch {
            source?.disconnect();
            source = undefined;
            analyser = undefined;
          }
        }
      }

      const elapsed = (now - start) / 1000;
      const seed = currentState === 'you' ? 2.3 : 0.8;
      let measured = 0;
      if (analyser) {
        analyser.getFloatTimeDomainData(samples);
        let energy = 0;
        for (const sample of samples) energy += sample * sample;
        measured = Math.min(1, Math.sqrt(energy / samples.length) * 8);
      }
      const fallback = talking ? syntheticLevel(elapsed, seed) : 0;
      // Real track energy leads when present. Between syllables a small
      // synthetic breath keeps the wave alive instead of collapsing flat.
      const target = talking ? (analyser ? Math.max(measured, fallback * 0.22) : fallback) : 0;
      smooth += (target - smooth) * (target > smooth ? 0.28 : 0.1);
      orb.style.setProperty('--energy', smooth.toFixed(3));

      bars.forEach((bar, index) => {
        const distanceFromCentre = Math.abs(index - (BAR_COUNT - 1) / 2) / ((BAR_COUNT - 1) / 2);
        const center = 1 - distanceFromCentre * 0.82;
        const wobble = 0.5 + 0.5 * Math.sin(elapsed * (7.6 + index * 0.72) + index * 1.9);
        const flutter = 0.5 + 0.5 * Math.sin(elapsed * 12.4 - index * 1.13 + 0.7);
        const shape = wobble * 0.56 + flutter * 0.44;
        const gain = currentState === 'maya' ? 1.78 : 1.95;
        const scale = Math.min(1, 0.12 + smooth * shape * center * gain);
        bar.style.transform = `scaleY(${scale.toFixed(3)})`;
      });
      frame = requestAnimationFrame(draw);
    }

    orb.style.setProperty('--energy', '0');
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      disconnectAnalyser();
      if (context) void context.close().catch(() => undefined);
      bars.forEach((bar) => { bar.style.transform = ''; });
      orb.style.removeProperty('--energy');
    };
  }, [voiceActive]);

  return (
    <div
      ref={root}
      className={`${styles.orb}${size === 'fill' ? ` ${styles.fill}` : ''}${className ? ` ${className}` : ''}`}
      data-state={state}
      aria-hidden="true"
    >
      <span className={styles.halo}><i /><i /></span>
      <svg className={styles.art} viewBox="0 0 200 200" fill="none" aria-hidden="true">
        <defs>
          <radialGradient id={`${id}-core`} cx="34%" cy="25%" r="82%">
            <stop offset="0" className={styles.coreHi} />
            <stop offset=".24" className={styles.coreLight} />
            <stop offset=".5" className={styles.coreMid} />
            <stop offset=".78" className={styles.coreDeep} />
            <stop offset="1" className={styles.coreBase} />
          </radialGradient>
          <radialGradient id={`${id}-accent-a`}>
            <stop offset="0" className={styles.accentA} stopOpacity=".95" />
            <stop offset="1" className={styles.accentA} stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${id}-accent-b`}>
            <stop offset="0" className={styles.accentB} stopOpacity=".9" />
            <stop offset="1" className={styles.accentB} stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${id}-light`}>
            <stop offset="0" stopColor="#ffffff" stopOpacity=".96" />
            <stop offset=".55" stopColor="#ffffff" stopOpacity=".32" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${id}-rim`} x1="12%" y1="0%" x2="88%" y2="100%">
            <stop offset="0" className={styles.rimOne} />
            <stop offset=".46" className={styles.rimTwo} />
            <stop offset="1" className={styles.rimThree} />
          </linearGradient>
          <linearGradient id={`${id}-orbit`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0" className={styles.rimThree} stopOpacity="0" />
            <stop offset=".3" className={styles.rimTwo} stopOpacity=".8" />
            <stop offset=".7" className={styles.rimOne} stopOpacity=".9" />
            <stop offset="1" className={styles.rimThree} stopOpacity="0" />
          </linearGradient>
          <clipPath id={`${id}-clip`}>
            <circle cx="100" cy="90" r="56" />
          </clipPath>
        </defs>

        <g className={styles.ground}>
          <ellipse cx="100" cy="167" rx="76" ry="14" stroke={`url(#${id}-rim)`} strokeWidth=".7" opacity=".16" />
          <ellipse cx="100" cy="167" rx="58" ry="9.6" stroke={`url(#${id}-rim)`} strokeWidth=".8" opacity=".28" />
          <ellipse cx="100" cy="167" rx="39" ry="5.6" stroke={`url(#${id}-rim)`} strokeWidth="1" opacity=".5" />
        </g>

        <g className={styles.orbit}>
          <ellipse cx="100" cy="94" rx="87" ry="24" stroke={`url(#${id}-orbit)`} strokeWidth=".9" />
        </g>

        <g className={styles.sphereLift}>
          <circle cx="100" cy="90" r="55" fill={`url(#${id}-accent-b)`} opacity=".55" />
          <circle cx="100" cy="90" r="56" fill={`url(#${id}-core)`} />
          <g clipPath={`url(#${id}-clip)`}>
            <g className={styles.plasma}>
              <ellipse cx="72" cy="70" rx="43" ry="39" fill={`url(#${id}-accent-a)`} opacity=".9" />
              <ellipse cx="128" cy="111" rx="45" ry="36" fill={`url(#${id}-accent-b)`} opacity=".76" />
              <ellipse cx="94" cy="117" rx="31" ry="24" fill={`url(#${id}-accent-a)`} opacity=".36" />
            </g>
            <ellipse className={styles.sheen} cx="79" cy="59" rx="29" ry="22" fill={`url(#${id}-light)`} />
            <ellipse cx="136" cy="128" rx="22" ry="16" fill={`url(#${id}-accent-b)`} opacity=".55" />
            <path d="M54 78c4-21 21-36 42-40" stroke="#fff" strokeOpacity=".58" strokeWidth="2.2" strokeLinecap="round" />
            <ellipse cx="100" cy="158" rx="64" ry="27" fill="#070216" opacity=".58" />
          </g>
          <circle cx="100" cy="90" r="56" stroke={`url(#${id}-rim)`} strokeWidth="1.5" opacity=".94" />
          <circle cx="100" cy="90" r="55" stroke="#fff" strokeOpacity=".11" strokeWidth=".9" />
        </g>
      </svg>

      <span ref={wave} className={styles.wave}>
        {Array.from({ length: BAR_COUNT }, (_, index) => <i key={index} />)}
      </span>

      {state === 'muted' && (
        <span className={styles.mutedBadge}>
          <MicOff strokeWidth={2.2} />
        </span>
      )}
    </div>
  );
}
