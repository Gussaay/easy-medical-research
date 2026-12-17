/** @type {import('tailwindcss').Config} */
// Nile and Nubia (design system "Easy Research Assistant design system").
// The app's existing colour names stay, but each now reads a CSS variable from src/styles/app-theme.css,
// so light and dark both work and opacity modifiers (bg-brand-50/60) still apply.
const v = (name) => `rgb(var(--c-app-${name}) / <alpha-value>)`;
const k = (name) => `rgb(var(--c-${name}) / <alpha-value>)`; // design-system tokens from src/styles/tokens.css
const ramp = (family, shades) => Object.fromEntries(shades.map((s) => [s, v(`${family}-${s}`)]));

module.exports = {
  darkMode: ['selector', '[data-theme="dark"]'],
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          ...ramp('brand', [50, 100, 200, 300, 400, 500, 600, 700, 800, 900]),
          DEFAULT: k('brand'), hover: k('brand-hover'), soft: k('brand-soft'), ink: k('brand-ink'), on: k('on-brand'),
        },
        gold: ramp('gold', [100, 300, 400, 500, 600]),
        slate: ramp('slate', [50, 100, 200, 300, 400, 500, 600, 700, 800, 900]),
        red: ramp('red', [50, 100, 200, 400, 500, 600, 700, 800]),
        green: ramp('green', [50, 100, 200, 600, 700, 800]),
        emerald: ramp('green', [50, 100, 200, 600, 700, 800]),
        amber: ramp('amber', [50, 100, 700, 800, 900]),
        success: v('success'), warning: v('warning'), danger: v('danger'),
        paper: v('paper'), card: v('card'),
        ink: { DEFAULT: v('ink'), secondary: k('ink-secondary'), muted: k('ink-muted') },
        surface: { DEFAULT: k('surface'), wash: k('surface-wash'), raised: k('surface-raised') },
        line: { DEFAULT: k('line'), strong: k('line-strong') },
        ochre: { DEFAULT: k('ochre'), soft: k('ochre-soft') },
        palm: { DEFAULT: k('palm'), on: k('on-palm') },
        focus: k('focus'),
      },
      fontFamily: {
        sans: ['var(--font-sans)'],
        serif: ['Georgia', '"Times New Roman"', 'serif'],
      },
      // IBM Plex Sans Arabic reads calmer at 600 and 700 than at 800.
      fontWeight: { bold: '600', extrabold: '700' },
      boxShadow: { card: 'var(--shadow-card)', sheet: 'var(--shadow-sheet)' },
      transitionDuration: { quick: 'var(--duration-quick)', base: 'var(--duration-base)', slow: 'var(--duration-slow)' },
      transitionTimingFunction: { standard: 'var(--ease-standard)', success: 'var(--ease-success)' },
      minHeight: { tap: 'var(--tap-min)', control: 'var(--control-height)' },
      minWidth: { tap: 'var(--tap-min)' },
      keyframes: {
        rise: { '0%': { opacity: 0, transform: 'translateY(8px)' }, '100%': { opacity: 1, transform: 'none' } },
        sheet: { '0%': { transform: 'translateY(100%)' }, '100%': { transform: 'none' } },
      },
      animation: { rise: 'rise 0.25s var(--ease-standard) both', sheet: 'sheet 0.3s var(--ease-standard) both' },
    },
  },
  plugins: [],
};
