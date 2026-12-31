'use client';

import { useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';

type RelatedApp = { platform: string; id?: string };
type AppNavigator = Navigator & {
  standalone?: boolean;
  getInstalledRelatedApps?: () => Promise<RelatedApp[]>;
};

export function OpenInAppCard() {
  const [installed, setInstalled] = useState(false);
  const [standalone, setStandalone] = useState(true);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const nav = navigator as AppNavigator;
    const standalone = window.matchMedia('(display-mode: standalone)');
    let active = true;
    async function check() {
      if (active) setStandalone(standalone.matches || Boolean(nav.standalone));
      if (standalone.matches || nav.standalone || !nav.getInstalledRelatedApps) {
        if (active) setInstalled(false);
        return;
      }
      try {
        const apps = await nav.getInstalledRelatedApps();
        const id = new URL('/', window.location.origin).href;
        if (active) setInstalled(!standalone.matches && !nav.standalone &&
          apps.some(app => app.platform === 'webapp' && (!app.id || app.id === id)));
      } catch {
        if (active) setInstalled(false);
      }
    }
    function onInstalled() { if (active && !standalone.matches) setInstalled(true); }
    void check();
    window.addEventListener('appinstalled', onInstalled);
    standalone.addEventListener('change', check);
    window.addEventListener('focus', check);
    return () => {
      active = false;
      window.removeEventListener('appinstalled', onInstalled);
      standalone.removeEventListener('change', check);
      window.removeEventListener('focus', check);
    };
  }, []);

  if (standalone) return null;
  return <section className="track-card track-card-available" aria-labelledby="open-app-title">
    <Smartphone size={22} aria-hidden="true" />
    <div className="track-copy">
      <h2 className="track-title" id="open-app-title">Sam’s Classroom app</h2>
      <p className="track-description">{installed ? 'Your browser reports the app is installed.' : 'Use the app from your home screen if you have installed it.'}</p>
      {installed
        ? <a className="btn-primary" href="web+samclassroom:open" onClick={() => setHelp(true)}>Open in app</a>
        : <button type="button" className="btn-primary" onClick={() => setHelp(!help)} aria-expanded={help}>Open in app</button>}
      {installed && <button type="button" className="text-link" onClick={() => setHelp(!help)} aria-expanded={help}>Having trouble opening?</button>}
      {help && <p role="status" className="track-description">Tap the Sam’s Classroom icon on your home screen or in your app menu. If it isn’t there, use your browser’s Add to Home Screen or Install option.</p>}
    </div>
  </section>;
}
