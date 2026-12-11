/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        // Deep academic navy with gold — the Easy Pedia family, tuned for
        // long reading: calm, serious, and warm at the edges.
        brand: {
          50: '#EEF3F9', 100: '#D9E4F2', 200: '#B3C7E4', 300: '#84A3CF',
          400: '#557DB4', 500: '#355E94', 600: '#24497A', 700: '#1A3862',
          800: '#12294A', 900: '#0B1C33',
        },
        gold: { 100: '#FBF0D0', 300: '#EBCB73', 400: '#E0B84A', 500: '#C99A22', 600: '#A67C12' },
        success: '#2F7D4F', warning: '#B97F10', danger: '#BC3B30',
        paper: '#F6F3EC', ink: '#0E1622',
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
