// Easy Medical Research mark, the owner's own idea of 26 Dec 2026: a speech
// bubble (the assistant) holding a heartbeat (medical) that rises into bars
// (research). It replaced the bracket pair [].
// variant "brand" = navy bubble, white in dark mode; "light" = white bubble (blue grounds).
// Up to 28 px a simpler drawing keeps it readable. The same shapes are in
// public/brand and android-res (made by scripts/brand-icons.mjs).
// animate = the bars grow (splash screen, long searches only). Honours prefers-reduced-motion via motion.css.
import { BRAND } from '../lib/brand.js';
import { BUBBLE, FULL, SMALL } from '../lib/logoShapes.js';

export default function Logo({ size = 40, variant = 'brand', animate = false, title = BRAND.latinName }) {
  const shape = size <= 28 ? SMALL : FULL;
  return (
    <svg width={size} height={size} viewBox="0 0 88 88" role="img" aria-label={title}
      className={`er-logo ${variant === 'light' ? 'er-logo-light' : ''} ${animate ? 'er-logo-anim' : ''}`}>
      <path className="bg" d={BUBBLE} />
      <g transform="translate(0 -5)">
        <path className="line" d={shape.line} fill="none" strokeWidth={shape.width} strokeLinecap="round" strokeLinejoin="round" />
        {shape.bars.map(([x, y, w, h], i) => <rect key={x} className="bar" style={{ animationDelay: `${i * 0.15}s` }} x={x} y={y} width={w} height={h} rx={shape.rx} />)}
      </g>
    </svg>
  );
}
