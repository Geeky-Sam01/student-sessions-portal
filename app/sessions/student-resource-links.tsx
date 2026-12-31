'use client';

import { useState } from 'react';
import { ArrowUpRight, FileText, Video } from 'lucide-react';

type ResourceLink = { label: string; url: string; iconName: 'material' | 'presentation' };

export function StudentResourceLinks({ sessionId, links }: { sessionId: number; links: ResourceLink[] }) {
  const [checkedOut, setCheckedOut] = useState<Record<string, boolean>>({});
  const checkoutKey = (link: ResourceLink) => `resource-checkout:${sessionId}:${link.iconName}:${link.url}`;
  const hasCheckedOut = (link: ResourceLink) => {
    if (checkedOut[link.iconName] !== undefined) return checkedOut[link.iconName];
    try { return window.localStorage.getItem(checkoutKey(link)) === '1'; } catch { return false; }
  };
  const checkout = (link: ResourceLink) => {
    try { window.localStorage.setItem(checkoutKey(link), '1'); } catch { /* The link still works when storage is unavailable. */ }
    setCheckedOut((current) => ({ ...current, [link.iconName]: true }));
  };

  return <div className="session-links student-session-links">
    {links.map((link) => {
      const Icon = link.iconName === 'presentation' ? Video : FileText;
      const pending = !hasCheckedOut(link);
      return <a key={link.iconName} className={`resource-link resource-link-primary${pending ? ' resource-link-pending' : ''}`} href={link.url} target="_blank" rel="noreferrer" onClick={() => checkout(link)} aria-label={`${link.label}${pending ? '; not checked out yet' : ''}; opens in a new tab`}>
        <Icon size={14} strokeWidth={1.8} aria-hidden="true" />
        {link.label}
        {pending && <span className="resource-pending-dot" aria-label="Not checked out" />}
        <ArrowUpRight className="resource-link-external" size={14} strokeWidth={1.8} aria-hidden="true" />
      </a>;
    })}
  </div>;
}
