// Easy Research Assistant mark: the letter ث with its three dots joined.
// variant "brand" = deep teal tile (light grounds), "light" = white tile (teal or dark grounds).
// animate = the dots link up (splash screen, long searches only). Honours prefers-reduced-motion via motion.css.
export default function Logo({ size = 40, variant = 'brand', animate = false, title = 'Easy Research Assistant' }) {
  const tile = variant === 'light' ? '#FFFFFF' : '#173B61';
  const bowl = variant === 'light' ? '#173B61' : '#FFFFFF';
  const dot = variant === 'light' ? '#FF6B57' : '#FF8F7F';
  return (
    <svg width={size} height={size} viewBox="0 0 88 88" role="img" aria-label={title} className={animate ? 'er-logo-anim' : undefined}>
      <rect width="88" height="88" rx="28" fill={tile} />
      <path d="M18 50C20 70 68 70 70 50" fill="none" stroke={bowl} strokeWidth="7" strokeLinecap="round" />
      <g stroke={dot} strokeWidth="2.5">
        <line className="l" x1="34" y1="34" x2="54" y2="34" />
        <line className="l" x1="34" y1="34" x2="44" y2="18" />
        <line className="l" x1="54" y1="34" x2="44" y2="18" />
      </g>
      <g fill={dot}>
        <circle className="d" cx="44" cy="18" r="6" />
        <circle className="d d2" cx="34" cy="34" r="6" />
        <circle className="d d3" cx="54" cy="34" r="6" />
      </g>
    </svg>
  );
}
