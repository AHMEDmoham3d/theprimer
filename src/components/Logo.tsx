interface LogoProps {
  size?: number;
  className?: string;
  variant?: 'light' | 'dark';
}

// The mark is deliberately plain: a geometric P with a prime tick, on a tile.
// It reads at 16px in a browser tab and at 48px on a landing hero.
export function Logo({ size = 36, className = '', variant = 'light' }: LogoProps) {
  const tile = variant === 'light' ? '#0a0a0a' : '#ffffff';
  const glyph = variant === 'light' ? '#ffffff' : '#0a0a0a';
  const accent = '#10b981';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Your prime"
    >
      <rect width="48" height="48" rx="13" fill={tile} />
      <rect
        x="0.75"
        y="0.75"
        width="46.5"
        height="46.5"
        rx="12.25"
        stroke={accent}
        strokeOpacity="0.35"
        strokeWidth="1.5"
      />

      {/* P: one stem, one bowl */}
      <path
        d="M17 36V13h8.5a7.5 7.5 0 0 1 0 15H17"
        stroke={glyph}
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* prime tick */}
      <path
        d="M33 10.5l-2.6 6"
        stroke={accent}
        strokeWidth="3.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
