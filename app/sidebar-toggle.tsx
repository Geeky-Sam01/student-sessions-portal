'use client';

import { useEffect, useState } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';

const preferenceKey = 'portal-sidebar-collapsed';

export function SidebarToggle() {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem(preferenceKey) === 'true';
    setCollapsed(saved);
    document.querySelector('.app-shell')?.classList.toggle('sidebar-collapsed', saved);
  }, []);

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem(preferenceKey, String(next));
    document.querySelector('.app-shell')?.classList.toggle('sidebar-collapsed', next);
  }

  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <button
      className="sidebar-toggle"
      type="button"
      onClick={toggle}
      aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      aria-expanded={!collapsed}
      aria-controls="portal-navigation"
      title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
    >
      <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
    </button>
  );
}
