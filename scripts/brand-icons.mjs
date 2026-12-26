// Draws every icon file from the one logo drawing (src/lib/logoShapes.js):
// the browser tab, the installed web app and the Android launcher and splash.
// The results are committed; run it again only when the logo changes:
//   node scripts/brand-icons.mjs   (needs Playwright's Chromium)
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { BUBBLE, FULL, NAVY, SMALL, TEAL, TEAL_ON_WHITE } from '../src/lib/logoShapes.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const NAME = 'Easy Medical Research';
const inner = (s, line, bar) => `<path d="${s.line}" fill="none" stroke="${line}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round"/>`
  + `<g fill="${bar}">${s.bars.map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${s.rx}"/>`).join('')}</g>`;
const svg = (body, label = true) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 88 88"${label ? ` role="img" aria-label="${NAME}"` : ''}>${body}</svg>`;
const bubble = (s, bg, line, bar) => svg(`<path fill="${bg}" d="${BUBBLE}"/><g transform="translate(0 -5)">${inner(s, line, bar)}</g>`);
/** The heartbeat and bars alone, k times the 88 grid, on a ground of the given shape. */
const tile = (ground, k, line = '#FFFFFF', bar = TEAL) => svg(`${ground}<g transform="translate(44 44) scale(${k}) translate(-44.5 -44)">${inner(FULL, line, bar)}</g>`);
const square = (rx) => `<rect width="88" height="88" rx="${rx}" fill="${NAVY}"/>`;
const disc = `<circle cx="44" cy="44" r="44" fill="${NAVY}"/>`;

const BRAND_DIR = 'src/assets/brand/';
writeFileSync('public/brand/era-favicon.svg', bubble(SMALL, NAVY, '#FFFFFF', TEAL));
writeFileSync(`${BRAND_DIR}era-mark.svg`, bubble(FULL, NAVY, '#FFFFFF', TEAL));
writeFileSync(`${BRAND_DIR}era-mark-light-tile.svg`, bubble(FULL, '#FFFFFF', NAVY, TEAL_ON_WHITE));
writeFileSync(`${BRAND_DIR}era-mark-mono.svg`, bubble(FULL, '#000000', '#FFFFFF', '#FFFFFF'));
writeFileSync(`${BRAND_DIR}era-app-icon-android.svg`, tile(square(0), 0.72));

const browser = await chromium.launch();
const page = await browser.newPage();
async function png(file, markup, size) {
  mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${markup}`);
  await page.screenshot({ path: file, omitBackground: true });
}
await png('public/icon-192.png', tile(square(20), 1), 192);
await png('public/icon-512.png', tile(square(20), 1), 512);
await png('public/icon-maskable-512.png', tile(square(0), 0.8), 512);
await png('public/apple-touch-icon.png', tile(square(0), 0.95), 180);

// Android: 48 dp launcher icons, and a 108 dp foreground whose middle 66 dp is always visible.
const RES = 'android-res/';
for (const [density, k] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
  await png(`${RES}mipmap-${density}/ic_launcher.png`, tile(square(14), 1), 48 * k);
  await png(`${RES}mipmap-${density}/ic_launcher_round.png`, tile(disc, 0.86), 48 * k);
  await png(`${RES}mipmap-${density}/ic_launcher_foreground.png`, tile('', 0.68), 108 * k);
}
await png(`${RES}drawable-xxhdpi/splash_mark.png`, tile('', 1), 480);
await browser.close();
console.log('Icons written to public/, src/assets/brand/ and android-res/.');
