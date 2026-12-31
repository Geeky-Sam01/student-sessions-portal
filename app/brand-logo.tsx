import logoVersion from '@/lib/brand-logo-version.json';

type BrandLogoProps = {
  className?: string;
  title?: string;
};

/** The active mark is shared with the favicon and installed app icons. */
export function BrandLogo({ className = '', title }: BrandLogoProps) {
  return (
    // The SVG is a small, local brand asset with a versioned URL.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={`brand-logo ${className}`.trim()}
      src={`/logo-variants/${logoVersion.version}.svg`}
      alt={title ?? ''}
      aria-hidden={title ? undefined : true}
      width={64}
      height={64}
    />
  );
}
