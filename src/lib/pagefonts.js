// The fonts research is written in, for devices that do not have them. A phone
// has no Times New Roman or Calibri; these free fonts have the same letter
// widths, so lines and pages break where they do in Word. The device's own
// font is used when it is there. Loaded only when a page uses them.
const files = import.meta.glob([
  '/node_modules/@fontsource/{tinos,arimo,carlito,caladea}/files/*-{latin,latin-ext}-{400,700}-{normal,italic}.woff2',
  '/node_modules/@fontsource/amiri/files/amiri-arabic-{400,700}-normal.woff2',
], { query: '?url', import: 'default', eager: true });

const LATIN = { latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD', 'latin-ext': 'U+0100-0130,U+0132-0151,U+0154-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1E9F,U+1EF2-1EFF' };
const ARABIC = 'U+0600-06FF,U+0750-077F,U+0870-08FF,U+FB50-FDFF,U+FE70-FEFC';
const SAME = { tinos: ['Times New Roman', 'Simplified Arabic', 'Traditional Arabic', 'Arabic Typesetting', 'Sakkal Majalla'], arimo: ['Arial', 'Helvetica'], carlito: ['Calibri'], caladea: ['Cambria'] };
const ARABIC_FACES = ['Times New Roman', 'Simplified Arabic', 'Traditional Arabic', 'Arabic Typesetting', 'Sakkal Majalla'];

let done = false;
export function loadPageFonts() {
  if (done || typeof document === 'undefined') return;
  done = true;
  const css = [];
  for (const [path, url] of Object.entries(files)) {
    const m = path.match(/files\/(\w+)-(latin-ext|latin|arabic)-(\d+)-(\w+)\.woff2$/);
    if (!m) continue;
    const [, font, set, weight, style] = m;
    const bold = weight === '700';
    const local = (n) => [`${n}${bold ? ' Bold' : ''}${style === 'italic' ? ' Italic' : ''}`];
    for (const name of set === 'arabic' ? ARABIC_FACES : SAME[font]) {
      css.push(`@font-face{font-family:"${name}";font-weight:${weight};font-style:${style};font-display:swap;src:${local(name).map((x) => `local("${x}")`).join(',')},url("${url}") format("woff2");unicode-range:${set === 'arabic' ? ARABIC : LATIN[set]}}`);
    }
  }
  const el = document.createElement('style');
  el.textContent = css.join('\n');
  document.head.append(el);
}
