'use client';

import { useEffect, useRef } from 'react';
import { MicOff } from 'lucide-react';
import type { MayaOrbScene } from './maya-orb-scene';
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

/** three.js r188 needs WebGL 2; probe first so unsupported browsers skip the chunk. */
function hasWebGL2() {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function syntheticLevel(seconds: number, seed: number) {
  const cadence = 0.5 + 0.5 * Math.sin(seconds * 5.1 + seed);
  const flutter = 0.5 + 0.5 * Math.sin(seconds * 9.7 + seed * 2.3 + Math.sin(seconds * 2.7) * 1.4);
  const phrase = Math.pow(0.5 + 0.5 * Math.sin(seconds * 1.65 + seed * 0.7), 0.7);
  return Math.min(0.95, 0.12 + phrase * (0.26 + cadence * 0.42 + flutter * 0.34));
}

/**
 * Maya's luminous 3D orb. A three.js sphere renders the glowing plasma body,
 * orbit line and voice-driven sonar rings, while plain CSS carries the ambient
 * halo, muted/disabled look and the no-WebGL fallback.
 */
export function MayaOrb({ state, size = 'stage', live, className }: MayaOrbProps) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const wave = useRef<HTMLSpanElement>(null);
  const sceneRef = useRef<MayaOrbScene | null>(null);
  const energyRef = useRef(0);
  const stateRef = useRef(state);
  stateRef.current = state;
  const propsRef = useRef({ state, live });
  propsRef.current = { state, live };
  const reducedRef = useRef(false);
  const voiceActive = state === 'maya' || state === 'you';

  useEffect(() => {
    reducedRef.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  // Live audio envelope and waveform bars. Idle, muted and disabled never
  // create an AudioContext or start an animation frame.
  useEffect(() => {
    const orb = root.current;
    const waveElement = wave.current;
    if (!orb || !waveElement) return;
    const bars = Array.from(waveElement.children) as HTMLElement[];

    if (!voiceActive) {
      energyRef.current = 0;
      return;
    }

    if (reducedRef.current) {
      energyRef.current = 0;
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
      energyRef.current = smooth;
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
      energyRef.current = 0;
      orb.style.removeProperty('--energy');
    };
  }, [voiceActive]);

  // Mount the three.js scene once; state and voice energy flow in through refs.
  useEffect(() => {
    const rootEl = root.current;
    const canvasEl = canvas.current;
    if (!rootEl || !canvasEl) return;
    if (!hasWebGL2()) {
      rootEl.dataset.gl = 'fallback';
      return;
    }
    let cancelled = false;
    let handle: MayaOrbScene | null = null;
    let frame = 0;
    let last = 0;
    let visible = true;
    let lost = false;
    let resizeObserver: ResizeObserver | undefined;
    let intersectionObserver: IntersectionObserver | undefined;
    let detachCanvas = () => undefined;

    const tick = (now: number) => {
      frame = 0;
      if (!handle || !visible || lost || document.hidden || reducedRef.current) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      handle.render(dt);
      frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };
    // Render only while mounted, on-screen, visible and motion is allowed.
    const sync = () => {
      if (!handle || lost) return;
      if (reducedRef.current || !visible || document.hidden) {
        stop();
        return;
      }
      if (!frame) {
        last = 0;
        frame = requestAnimationFrame(tick);
      }
    };

    (async () => {
      try {
        const { createMayaOrbScene } = await import('./maya-orb-scene');
        if (cancelled) return;
        handle = createMayaOrbScene(canvasEl, {
          getState: () => stateRef.current,
          getEnergy: () => energyRef.current,
          reducedMotion: () => reducedRef.current,
        });
        sceneRef.current = handle;
        handle.resize();
        handle.render(0);

        const onContextLost = (event: Event) => {
          event.preventDefault();
          lost = true;
          stop();
          rootEl.dataset.gl = 'fallback';
        };
        canvasEl.addEventListener('webglcontextlost', onContextLost);
        detachCanvas = () => canvasEl.removeEventListener('webglcontextlost', onContextLost);

        resizeObserver = new ResizeObserver(() => {
          handle?.resize();
          if (reducedRef.current) handle?.render(0);
        });
        resizeObserver.observe(canvasEl);

        intersectionObserver = new IntersectionObserver((entries) => {
          visible = entries.some((entry) => entry.isIntersecting);
          if (visible && reducedRef.current) handle?.render(0);
          sync();
        }, { rootMargin: '80px' });
        intersectionObserver.observe(rootEl);
        document.addEventListener('visibilitychange', sync);

        rootEl.dataset.gl = 'ready';
        sync();
      } catch {
        if (!cancelled) rootEl.dataset.gl = 'fallback';
      }
    })();

    return () => {
      cancelled = true;
      stop();
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      document.removeEventListener('visibilitychange', sync);
      detachCanvas();
      if (handle) {
        handle.dispose();
        handle = null;
      }
      sceneRef.current = null;
    };
  }, []);

  // In reduced-motion mode the scene renders a single still per state change.
  useEffect(() => {
    if (reducedRef.current) sceneRef.current?.render(0);
  }, [state]);

  return (
    <div
      ref={root}
      className={`${styles.orb}${size === 'fill' ? ` ${styles.fill}` : ''}${className ? ` ${className}` : ''}`}
      data-state={state}
      data-gl="loading"
      aria-hidden="true"
    >
      <span className={styles.halo} />
      <span className={styles.fallback} />
      <canvas ref={canvas} className={styles.canvas} />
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
