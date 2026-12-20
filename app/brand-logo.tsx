type BrandLogoProps = {
  className?: string;
  title?: string;
};

/**
 * Person-over-open-book mark. Decorative by default; pass `title` to expose it
 * to assistive technology. The gaps around the shoulders and between the pages
 * are transparent, so the mark works on any surface. Keep the geometry in sync
 * with `public/logo-mark.svg`, which is the static favicon/social copy.
 */
export function BrandLogo({ className = '', title }: BrandLogoProps) {
  return (
    <svg
      className={`brand-logo ${className}`.trim()}
      viewBox="0 0 64 64"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {title ? <title>{title}</title> : null}
      <defs>
        {/* The expanded book silhouette cuts a transparent seam through the shoulders. */}
        <mask id="brand-logo-gap" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
          <rect width="64" height="64" fill="#fff" />
          <g fill="#000" stroke="#000" strokeWidth="2.4" strokeLinejoin="round">
            <path d="M32 26 9 34.4V39.6A3.5 3.5 0 0 1 9 46.6V51.8L32 58.2Z" />
            <path d="M32 26 55 34.4V39.6A3.5 3.5 0 0 0 55 46.6V51.8L32 58.2Z" />
          </g>
        </mask>
      </defs>
      <g className="brand-logo__figure" fill="currentColor">
        <circle className="brand-logo__head" cx="32" cy="12.4" r="8.1" />
        <g mask="url(#brand-logo-gap)">
          <path
            className="brand-logo__shoulders"
            d="M24.9 23C27 22.3 29.4 22 32 22s5 .3 7.1 1c3.3 1.8 5.5 4.6 6.4 8.3H18.5c.9-3.7 3.1-6.5 6.4-8.3Z"
          />
        </g>
        <g className="brand-logo__page brand-logo__page--left">
          <path d="M30.8 26 9 34.4V39.6A3.5 3.5 0 0 1 9 46.6V51.8L30.8 58.2Z" />
        </g>
        <g className="brand-logo__page brand-logo__page--right">
          <path d="M33.2 26 55 34.4V39.6A3.5 3.5 0 0 0 55 46.6V51.8L33.2 58.2Z" />
        </g>
      </g>
    </svg>
  );
}
