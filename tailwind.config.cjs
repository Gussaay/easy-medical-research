/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        // Deep academic navy with gold — the Easy Pedia family, tuned for
        // long reading: calm, serious, and warm at the edges.
        // Design system v1.0 tokens (section 2): teal brand, amber decision.
        brand: {
          50: '#E3EFEC', 100: '#CBE0D6', 200: '#9FC6BC', 300: '#6FA99D',
          400: '#3E8A7D', 500: '#14786C', 600: '#0F5A52', 700: '#0D4E47',
          800: '#0F5A52', 900: '#0E2E2B',
        },
        gold: { 100: '#FBF0DE', 300: '#FBE7C4', 400: '#E9A23B', 500: '#D98A2B', 600: '#8F4A12' },
        success: '#2A7358', warning: '#B4661C', danger: '#A3463A',
        paper: '#F6F3ED', ink: '#0E2E2B',
      },
      fontFamily: {
        sans: ['Tajawal', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        serif: ['Georgia', '"Times New Roman"', 'serif'],
      },
      keyframes: {
        rise: { '0%': { opacity: 0, transform: 'translateY(8px)' }, '100%': { opacity: 1, transform: 'none' } },
        sheet: { '0%': { transform: 'translateY(100%)' }, '100%': { transform: 'none' } },
      },
      animation: { rise: 'rise 0.25s ease-out both', sheet: 'sheet 0.22s ease-out both' },
    },
  },
  plugins: [],
};
