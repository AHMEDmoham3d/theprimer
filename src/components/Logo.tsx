import { useId, useState } from 'react';

interface LogoProps {
  size?: number;
  className?: string;
  variant?: 'light' | 'dark';
  /** Overrides the mark shown. Defaults to the ?mark= query value, then 'stroke'. */
  mark?: MarkId;
  /** Overrides the mark's animation. Defaults to the ?anim= query value, then 'drop'. */
  anim?: AnimId;
}

export type AnimId = 'drop' | 'fill' | 'off';

function resolveAnim(explicit?: AnimId): AnimId {
  if (explicit) return explicit;
  if (typeof window === 'undefined') return 'drop';
  const q = (new URLSearchParams(window.location.search).get('anim') || '').toLowerCase();
  if (q === '2' || q === 'fill' || q === 'thicken') return 'fill';
  if (q === 'off' || q === 'none' || q === '0') return 'off';
  return 'drop';
}

export type MarkId = 'stroke' | 'prime' | 'y' | 'tick' | 'arc' | 'rise' | 'sweep';

export const MARK_IDS: MarkId[] = ['stroke', 'prime', 'y', 'tick', 'arc', 'rise', 'sweep'];

function resolveMark(explicit?: MarkId): MarkId {
  if (explicit) return explicit;
  if (typeof window === 'undefined') return 'stroke';
  const q = new URLSearchParams(window.location.search).get('mark');
  const ok: MarkId[] = ['prime', 'y', 'tick', 'arc', 'rise', 'sweep'];
  return ok.includes(q as MarkId) ? (q as MarkId) : 'stroke';
}

/**
 * The product mark. 'stroke' is the mark currently shipped (Prime stroke: a Y
 * whose right arm runs long and carries the prime). The older marks stay
 * reachable through ?mark= so they can still be compared in place.
 */
export function Logo({ size = 36, className = '', variant = 'light', mark, anim }: LogoProps) {
  const id = resolveMark(mark);
  const ink = variant === 'light' ? '#ffffff' : '#0a0a0a';
  // Every mount plays the mark's entrance; hovering the mark replays it by
  // remounting the animated layers (see .pd-* / .pm-* in index.css).
  const uid = useId().replace(/:/g, '');
  const [replay, setReplay] = useState(0);

  if (id === 'stroke') {
    // Prime stroke. Single path drawn on a 32-unit grid; the viewBox crops the
    // glyph so it optically matches the wordmark's cap height at any size.
    //
    // Two takes on the same drawing, chosen with ?anim=2 (fill) and ?anim=off.
    // Neither touches the glyph: both finish on the path below, untouched.
    const take = resolveAnim(anim);
    const markPath = 'M 13.77 13.58 L 9.85 9.66 L 5.93 13.58 L 11.00 18.65 L 11.28 26.00 L 16.27 26.00 L 16.54 18.65 L 25.27 9.92 L 21.35 6.00 Z';
    const svgProps = {
      width: size,
      height: size,
      viewBox: '3.1 3.5 25 25',
      fill: 'none',
      className,
      xmlns: 'http://www.w3.org/2000/svg',
      role: 'img',
      'aria-label': 'Your prime',
      onMouseEnter: () => setReplay((n) => n + 1),
    } as const;

    if (take === 'off') {
      return (
        <svg width={size} height={size} viewBox="3.1 3.5 25 25" fill="none" className={className} xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Your prime">
          <path d={markPath} fill="currentColor" />
        </svg>
      );
    }

    if (take === 'fill') {
      // Take two: the mark is drawn as a thin pen line, then the line swells
      // into the full weight. The mask strokes end wider than the glyph, so the
      // last frame is the plain path again.
      const maskId = `prime-fill-${uid}`;
      return (
        <svg {...svgProps}>
          <defs>
            <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
              <g key={replay}>
                <path className="pm-check" d="M 7.71 11.44 L 13.77 17.50 L 23.45 7.82" pathLength={1} fill="none" stroke="#ffffff" strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
                <path className="pm-stem" d="M 13.78 17.40 L 13.78 26.30" pathLength={1} fill="none" stroke="#ffffff" strokeWidth={9} strokeLinecap="round" />
              </g>
            </mask>
          </defs>
          <path d={markPath} fill="currentColor" mask={`url(#${maskId})`} />
        </svg>
      );
    }

    // Take one: a quick pen line draws the check, then the mark drops onto it
    // and locks in.
    return (
      <svg {...svgProps}>
        <g key={`mark-${replay}`} className="pd-mark">
          <path d={markPath} fill="currentColor" />
        </g>
        <g key={`line-${replay}`} className="pd-line">
          <path d="M 8.53 12.26 L 13.77 17.50 L 22.67 8.60" pathLength={1} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </svg>
    );
  }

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
