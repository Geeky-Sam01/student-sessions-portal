'use client';

import { useEffect, useRef, useState } from 'react';

export function useMayaReplay(track: MediaStreamTrack | null, speaking: boolean) {
  const [available, setAvailable] = useState(false);
  const url = useRef<string | null>(null);
  const playback = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!track || !speaking || typeof MediaRecorder === 'undefined') return;
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(new MediaStream([track]));
    } catch {
      return;
    }
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = () => {
      if (!chunks.length) return;
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType }));
      setAvailable(true);
    };
    try { recorder.start(); } catch { return; }
    return () => {
      if (recorder.state !== 'inactive') recorder.stop();
    };
  }, [track, speaking]);

  useEffect(() => () => {
    playback.current?.pause();
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
  }, []);

  function repeat() {
    if (!url.current) return;
    playback.current?.pause();
    const audio = new Audio(url.current);
    playback.current = audio;
    void audio.play().catch(() => undefined);
  }
  return { available, repeat };
}
