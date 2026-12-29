'use client';

import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { Room } from 'livekit-client';
import { MicOff } from 'lucide-react';

export function InterviewWave({ room, remoteTrack, speaking, muted, enabled }: {
  room: RefObject<Room | null>;
  remoteTrack: MediaStreamTrack | null;
  speaking: boolean;
  muted: boolean;
  enabled: boolean;
}) {
  const wave = useRef<HTMLSpanElement>(null);
  const selection = useRef({ remoteTrack, speaking, muted });
  useEffect(() => {
    selection.current = { remoteTrack, speaking, muted };
  }, [remoteTrack, speaking, muted]);

  useEffect(() => {
    const element = wave.current;
    if (!element || !enabled) return;
    let context: AudioContext | undefined;
    let source: MediaStreamAudioSourceNode | undefined;
    let analyser: AnalyserNode | undefined;
    let track: MediaStreamTrack | undefined;
    let frame = 0;
    let smooth = 0;
    const samples = new Float32Array(256);
    const bars = Array.from(element.children) as HTMLElement[];
    function draw() {
      const localTrack = Array.from(room.current?.localParticipant.audioTrackPublications.values() ?? [])
        .find((publication) => publication.track)?.track?.mediaStreamTrack;
      const current = selection.current;
      const next = current.speaking ? current.remoteTrack ?? undefined : current.muted ? undefined : localTrack;
      if (next !== track) {
        source?.disconnect();
        analyser?.disconnect();
        source = undefined;
        analyser = undefined;
        track = next;
        if (track && track.readyState === 'live') {
          try {
            context ??= new AudioContext();
            if (context.state === 'suspended') void context.resume().catch(() => undefined);
            analyser = context.createAnalyser();
            analyser.fftSize = 256;
            source = context.createMediaStreamSource(new MediaStream([track]));
            source.connect(analyser);
          } catch {
            analyser = undefined;
          }
        }
      }
      let level = 0;
      if (analyser) {
        analyser.getFloatTimeDomainData(samples);
        let energy = 0;
        for (const sample of samples) energy += sample * sample;
        level = Math.min(1, Math.sqrt(energy / samples.length) * 7);
      }
      smooth += (level - smooth) * (level > smooth ? .24 : .09);
      const now = performance.now() / 220;
      bars.forEach((bar, index) => {
        const shape = .55 + .45 * Math.sin(now + index * 1.7) ** 2;
        const center = 1 - Math.abs(index - 4) / 7;
        bar.style.transform = `scaleY(${.18 + smooth * shape * center * 2.1})`;
      });
      frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      source?.disconnect();
      analyser?.disconnect();
      if (context) void context.close().catch(() => undefined);
      bars.forEach((bar) => { bar.style.transform = ''; });
    };
  }, [room, enabled]);

  return (
    <div className="interview-orb" data-speaker={speaking ? 'maya' : 'student'} aria-hidden="true">
      <span ref={wave} className="interview-voice-wave" hidden={muted && !speaking}>
        {Array.from({ length: 9 }, (_, index) => <i key={index} />)}
      </span>
      {muted && !speaking && <MicOff size={24} />}
    </div>
  );
}
