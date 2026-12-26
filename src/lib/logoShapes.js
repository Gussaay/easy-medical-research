// The drawing of the logo on an 88 grid, shared by the app (Logo.jsx) and the
// icon maker (scripts/brand-icons.mjs), so every size is the same mark.
export const NAVY = '#001C5E';
export const TEAL = '#04D5C0'; // bars on navy
export const TEAL_ON_WHITE = '#00B8A6';

export const BUBBLE = 'M19 3H69A17 17 0 0 1 86 20V58A17 17 0 0 1 69 75H34L17.5 85.5Q14 87 14.2 83.2L14.8 74.5A17 17 0 0 1 2 58V20A17 17 0 0 1 19 3Z';
export const FULL = {
  line: 'M13 49H19.5L27 26L34.5 62L39 49H42', width: 5.4, rx: 2.2,
  bars: [[48, 45, 7.6, 17], [58.2, 35.5, 7.6, 26.5], [68.4, 26, 7.6, 36]],
};
/** For a browser tab: thicker, with two bars. */
export const SMALL = {
  line: 'M12 48H18L26 24L36 63L41 49', width: 7.5, rx: 2.5,
  bars: [[50, 42, 11, 24], [66, 22, 11, 44]],
};
