interface LogoProps {
  size?: number;
  className?: string;
  variant?: 'light' | 'dark';
  /** Overrides the mark shown. Defaults to the ?mark= query value, then 'prime'. */
  mark?: MarkId;
}

export type MarkId = 'prime' | 'y' | 'tick' | 'arc' | 'rise' | 'sweep';

export const MARK_IDS: MarkId[] = ['prime', 'y', 'tick', 'arc', 'rise', 'sweep'];

function resolveMark(explicit?: MarkId): MarkId {
  if (explicit) return explicit;
  if (typeof window === 'undefined') return 'prime';
  const q = new URLSearchParams(window.location.search).get('mark');
  const ok: MarkId[] = ['y', 'tick', 'arc', 'rise', 'sweep'];
  return ok.includes(q as MarkId) ? (q as MarkId) : 'prime';
}

/**
 * The product mark. 'prime' is the mark currently shipped; the other three are
 * candidate redraws kept behind ?mark= so they can be compared in place.
 */
export function Logo({ size = 36, className = '', variant = 'light', mark }: LogoProps) {
  const id = resolveMark(mark);
  const ink = variant === 'light' ? '#ffffff' : '#0a0a0a';

  if (id === 'prime') {
    const tile = variant === 'light' ? '#0a0a0a' : '#ffffff';
    const glyph = variant === 'light' ? '#ffffff' : '#0a0a0a';
    const accent = '#10b981';
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Your prime">
        <rect width="48" height="48" rx="13" fill={tile} />
        <rect x="0.75" y="0.75" width="46.5" height="46.5" rx="12.25" stroke={accent} strokeOpacity="0.35" strokeWidth="1.5" />
        <path d="M17 36V13h8.5a7.5 7.5 0 0 1 0 15H17" stroke={glyph} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M33 10.5l-2.6 6" stroke={accent} strokeWidth="3.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (id === 'y') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Your prime">
        <path d="M5 4 L12 12.2 L19 4 M12 12.2 L12 20" stroke={ink} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (id === 'tick') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Your prime">
        <path d="M14.6 4.2 L10.2 14.4" stroke={ink} strokeWidth="3.4" strokeLinecap="round" />
      </svg>
    );
  }

  if (id === 'rise' || id === 'sweep') {
    // Refined rising stroke: sits in the upper half of the box so it optically
    // aligns with the wordmark's cap height (top) and baseline (bottom).
    const d = id === 'rise'
      ? 'M5.8 12.2 C 9.6 9.5, 13.6 6.2, 18.2 2.9'
      : 'M5.8 12.2 C 10.6 11.5, 13.4 4.4, 18.2 2.9';
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Your prime">
        <path d={d} stroke={ink} strokeWidth="1.9" strokeLinecap="round" />
      </svg>
    );
  }

  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Your prime">
      <path d="M4.6 19.4 C 10.2 19.4, 11.4 4.6, 19.4 4.6" stroke={ink} strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
