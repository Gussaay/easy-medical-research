// Easy Research Assistant mark: the bracket pair [], the owner's mark from
// 18 Dec 2026 (it replaced the letter ث, and the book it was often read as).
// A citation bracket says what the app does: a claim, and the source behind it.
// variant "brand" = deep blue tile (light grounds), "light" = white tile (blue or dark grounds).
// animate = the brackets draw in (splash screen, long searches only). Honours prefers-reduced-motion via motion.css.
import { BRAND } from '../lib/brand.js';

export default function Logo({ size = 40, variant = 'brand', animate = false, title = BRAND.arabicName }) {
  const tile = variant === 'light' ? '#FFFFFF' : '#173B61';
  const ink = variant === 'light' ? '#173B61' : '#FFFFFF';
  return (
    <svg width={size} height={size} viewBox="0 0 88 88" role="img" aria-label={title} className={animate ? 'er-logo-anim' : undefined}>
      <rect width="88" height="88" rx="28" fill={tile} />
      <g fill="none" stroke={ink} strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round">
        <path className="l" d="M37 23H27V65H37" />
        <path className="l l2" d="M51 23H61V65H51" />
      </g>
    </svg>
  );
}
