'use client';

import logoVersion from '@/lib/brand-logo-version.json';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Download, Share, X } from 'lucide-react';

type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const DISMISS_KEY = 'classroom-install-dismissed';
const REMIND_AFTER = 30 * 24 * 60 * 60 * 1000;

export function InstallAppPrompt({ enabled }: { enabled: boolean }) {
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const [mobile, setMobile] = useState(false);
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [hidden, setHidden] = useState(true);
  const [instructions, setInstructions] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)');
    const phone = window.matchMedia('(max-width: 768px)');
    const updateMobile = () => setMobile(phone.matches);
    updateMobile();
    phone.addEventListener('change', updateMobile);
    const appleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    setIos(appleMobile);
    let dismissed = false;
    try {
      const value = Number(localStorage.getItem(DISMISS_KEY));
      dismissed = value > 0 && Date.now() - value < REMIND_AFTER;
    } catch { /* Storage may be unavailable. */ }
    const isInstalled = () => standalone.matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    setHidden(dismissed || isInstalled());
    function onInstall(event: Event) {
      event.preventDefault();
      setInstallEvent(event as InstallEvent);
    }
    function onInstalled() {
      setHidden(true);
      setInstallEvent(null);
    }
    function onDisplayChange() {
      if (isInstalled()) onInstalled();
    }
    window.addEventListener('beforeinstallprompt', onInstall);
    window.addEventListener('appinstalled', onInstalled);
    standalone.addEventListener('change', onDisplayChange);
    return () => {
      window.removeEventListener('beforeinstallprompt', onInstall);
      window.removeEventListener('appinstalled', onInstalled);
      standalone.removeEventListener('change', onDisplayChange);
      phone.removeEventListener('change', updateMobile);
    };
  }, []);

  const show = enabled && mobile && !hidden && (ios || Boolean(installEvent)) && pathname === '/sessions';
  useEffect(() => {
    if (!show) return;
    const element = dialog.current;
    const previous = document.activeElement as HTMLElement | null;
    element?.showModal();
    return () => {
      element?.close();
      if (previous?.isConnected) previous.focus();
    };
  }, [show]);

  function dismiss() {
    setHidden(true);
    setInstructions(false);
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* Storage may be unavailable. */ }
  }

  async function install() {
    if (!installEvent) return;
    try {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      if (choice.outcome === 'dismissed') dismiss();
      else setHidden(true);
    } catch {
      dismiss();
    } finally {
      setInstallEvent(null);
    }
  }

  if (!show) return null;

  return (
    <dialog ref={dialog} className="install-app-prompt" aria-labelledby="install-app-title"
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
      onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}>
      <img src={`/app-icon-192.png?v=${logoVersion.version}`} alt="" width={64} height={64} />
      <div className="install-app-copy">
        <h2 id="install-app-title">Install Sam’s Classroom</h2>
        <p>Open your learning space from your home screen.</p>
        {instructions && <p role="status"><Share size={15} aria-hidden="true" /> On iPhone or iPad, open the browser’s Share menu and choose Add to Home Screen.</p>}
        <div className="install-app-actions">
          <button type="button" onClick={() => ios ? setInstructions(!instructions) : void install()}>
            <Download size={15} aria-hidden="true" /> {ios ? 'How to install' : 'Install app'}
          </button>
          <button type="button" onClick={dismiss}>Not now</button>
        </div>
      </div>
      <button className="install-app-close" type="button" aria-label="Dismiss install suggestion" onClick={dismiss}><X size={17} /></button>
    </dialog>
  );
}
