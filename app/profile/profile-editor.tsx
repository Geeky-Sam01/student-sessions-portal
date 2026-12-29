'use client';

import { useState } from 'react';
import { LearningProfileForm } from '../student-onboarding';
import type { LearningProfile } from '@/lib/student-profile-types';

export function ProfileEditor({ profile }: { profile: LearningProfile }) {
  const [saved, setSaved] = useState(false);
  return <div className="profile-editor">
    <LearningProfileForm initial={profile} onSaved={() => setSaved(true)} />
    {saved && <p role="status">Your learning profile has been saved.</p>}
  </div>;
}
