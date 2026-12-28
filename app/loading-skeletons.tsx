function SkeletonBlock({ className = '' }: { className?: string }) {
  return <span className={`loading-skeleton ${className}`} aria-hidden="true" />;
}

export function TrackChooserSkeleton() {
  return <section className="loading-skeleton-page" aria-label="Loading tracks" aria-busy="true">
    <header className="page-header"><div><SkeletonBlock className="skeleton-title" /><SkeletonBlock className="skeleton-subtitle" /></div></header>
    <div className="track-grid">{[0, 1].map((item) => <div className="track-card" key={item}><SkeletonBlock className="skeleton-icon" /><div className="skeleton-track-copy"><SkeletonBlock className="skeleton-kicker" /><SkeletonBlock className="skeleton-track-title" /><SkeletonBlock className="skeleton-track-description" /></div></div>)}</div>
    <p className="sr-only">Loading your tracks…</p>
  </section>;
}

export function SessionCardsSkeleton() {
  return <section className="loading-skeleton-page" aria-label="Loading sessions" aria-busy="true">
    <header className="page-header session-page-header"><div><SkeletonBlock className="skeleton-title" /><SkeletonBlock className="skeleton-subtitle" /></div><SkeletonBlock className="skeleton-booking" /></header>
    <div className="session-carousel-track" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map((item) => <div className="card session-card student-session-card" key={item}><div><div className="skeleton-session-meta"><SkeletonBlock className="skeleton-pill" /><SkeletonBlock className="skeleton-date" /></div><SkeletonBlock className="skeleton-session-title" /><SkeletonBlock className="skeleton-session-description" /></div><div className="session-links"><SkeletonBlock className="skeleton-resource-link" /><SkeletonBlock className="skeleton-resource-link" /></div></div>)}</div>
    <p className="sr-only">Loading your sessions…</p>
  </section>;
}

export function ResourcesTableSkeleton() {
  return <section className="loading-skeleton-page" aria-label="Loading resources" aria-busy="true">
    <header className="page-header"><div><SkeletonBlock className="skeleton-title" /><SkeletonBlock className="skeleton-subtitle" /></div></header>
    <div className="table-panel skeleton-table-panel"><table className="data-table" aria-hidden="true"><thead><tr><th>Resource</th><th>Type</th><th>Description</th><th>Link</th></tr></thead><tbody>
      {[0, 1, 2, 3, 4].map((item) => <tr key={item}><td><SkeletonBlock className="skeleton-table-primary" /></td><td><SkeletonBlock className="skeleton-table-short" /></td><td><SkeletonBlock className="skeleton-table-description" /></td><td><SkeletonBlock className="skeleton-table-link" /></td></tr>)}
    </tbody></table></div>
    <p className="sr-only">Loading shared resources…</p>
  </section>;
}
