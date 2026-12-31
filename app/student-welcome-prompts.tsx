'use client';

import { useCallback, useState } from 'react';
import { NewYearGreeting } from './new-year-greeting';
import { InstallAppPrompt } from './install-app-prompt';

export function StudentWelcomePrompts({ studentId }: { studentId: string }) {
  const [greetingComplete, setGreetingComplete] = useState(false);
  const completeGreeting = useCallback(() => setGreetingComplete(true), []);
  return <>
    <NewYearGreeting studentId={studentId} onComplete={completeGreeting} />
    <InstallAppPrompt enabled={greetingComplete} />
  </>;
}
