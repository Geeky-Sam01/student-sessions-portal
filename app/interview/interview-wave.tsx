'use client';

import type { RefObject } from 'react';
import type { Room } from 'livekit-client';
import { MayaOrb, type MayaOrbState } from './maya-orb';

/**
 * Maps the live interview state onto the shared Maya orb.
 * Precedence: disabled → Maya speaking → muted → student speaking → idle.
 */
export function resolveMayaOrbState(input: {
  speaking: boolean;
  studentSpeaking?: boolean;
  muted: boolean;
  enabled: boolean;
}): MayaOrbState {
  if (!input.enabled) return 'disabled';
  if (input.speaking) return 'maya';
  if (input.muted) return 'muted';
  if (input.studentSpeaking) return 'you';
  return 'idle';
}

function currentLocalTrack(room: Room | null) {
  const publications = room?.localParticipant.audioTrackPublications;
  if (!publications) return null;
  for (const publication of publications.values()) {
    const track = publication.track?.mediaStreamTrack;
    if (track && track.readyState === 'live') return track;
  }
  return null;
}

/**
 * Live interview wrapper: gives the orb access to Maya's remote track and the
 * student's microphone so real voice energy drives the wave and glow.
 */
export function InterviewWave({ room, remoteTrack, speaking, studentSpeaking = false, muted, enabled }: {
  room: RefObject<Room | null>;
  remoteTrack: MediaStreamTrack | null;
  speaking: boolean;
  studentSpeaking?: boolean;
  muted: boolean;
  enabled: boolean;
}) {
  const state = resolveMayaOrbState({ speaking, studentSpeaking, muted, enabled });
  return (
    <MayaOrb
      state={state}
      size="fill"
      live={{
        enabled,
        trackFor: (voice) => (voice === 'maya' ? remoteTrack : currentLocalTrack(room.current)),
      }}
    />
  );
}
