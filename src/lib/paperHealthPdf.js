// Draws the paper health report on one A4 page, in English or Arabic, and
// gives it back as a PDF or a PNG (the PNG is what people send on WhatsApp).
// Drawn on a canvas so Arabic shapes correctly. Browser only.
import qrcode from 'qrcode-generator';
import { jpegPagesPdf } from './figureExport.js';
import { APP_NAME, APP_URL, STATE_LABEL } from './paperHealth.js';

const ARABIC = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;
const W = 1240; // A4 at 150 dpi
const H = 1754;
const M = 84;
const FONT = '"IBM Plex Sans Arabic", "Segoe UI", "Noto Naskh Arabic", sans-serif';

const C = {
  brand: '#233A8C', brandDeep: '#1C2F73', gold: '#F0C27B', ink: '#1A1F3D', muted: '#555B7A', line: '#DDE1EC', wash: '#F5F6FA',
  good: '#2F6B4F', goodBg: '#E6F2EC', warn: '#B7791F', warnBg: '#FBF0DC', bad: '#B3261E', badBg: '#FBE7E5', none: '#8A90A8', noneBg: '#EEF0F5',
};
const TONE = { good: [C.good, C.goodBg], warn: [C.warn, C.warnBg], bad: [C.bad, C.badBg], unchecked: [C.none, C.noneBg], '': [C.muted, C.wash] };

function wrap(ctx, text, width) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width <= width || !cur) cur = next;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** The app's mark: three linked dots over an open arc. */
function drawMark(ctx, x, y, s) {
  const k = s / 88;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.fillStyle = '#FFFFFF1F';
  roundRect(ctx, 0, 0, 88, 88, 28); ctx.fill();
  ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(18, 50); ctx.bezierCurveTo(20, 70, 68, 70, 70, 50); ctx.stroke();
  ctx.strokeStyle = C.gold; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(34, 34); ctx.lineTo(54, 34); ctx.lineTo(44, 18); ctx.closePath(); ctx.stroke();
  ctx.fillStyle = C.gold;
  for (const [cx, cy] of [[44, 18], [34, 34], [54, 34]]) { ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}

function drawQr(ctx, text, x, y, size) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const cell = size / (n + 2);
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(x, y, size, size);
  ctx.fillStyle = C.ink;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (qr.isDark(r, c)) ctx.fillRect(x + (c + 1) * cell, y + (r + 1) * cell, Math.ceil(cell), Math.ceil(cell));
    }
  }
}

async function fontsReady() {
  if (!document.fonts) return;
  try {
    await Promise.all(['400', '600', '700'].map((w) => document.fonts.load(`${w} 24px "IBM Plex Sans Arabic"`, 'Aa بحث')));
    await document.fonts.ready;
  } catch { /* the fallback fonts still draw */ }
}

/** Draws the report and returns the canvas. */
export async function drawPaperHealth(report, lang = 'en') {
  await fontsReady();
  const ar = lang === 'ar';
  const t = (o) => (o ? (ar ? o.ar : o.en) : '');
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'top';
  // x from the reading start: left in English, right in Arabic.
  const X = (x, w = 0) => (ar ? W - x - w : x);
  const font = (size, weight = 400) => { ctx.font = `${weight} ${size}px ${FONT}`; };
  const text = (s, x, y, { size = 22, weight = 400, color = C.ink, end = false } = {}) => {
    font(size, weight);
    ctx.fillStyle = color;
    // Left and right are absolute: the start of a line is the right edge in Arabic.
    ctx.textAlign = end !== ar ? 'right' : 'left';
    ctx.direction = ARABIC.test(s) ? 'rtl' : 'ltr';
    ctx.fillText(s, x, y);
  };

  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, W, H);

  // Header band.
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, ar ? C.brandDeep : C.brand); grad.addColorStop(1, ar ? C.brand : C.brandDeep);
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, 196);
  ctx.fillStyle = C.gold; ctx.fillRect(0, 196, W, 6);
  drawMark(ctx, X(M, 104), 46, 104);
  const afterMark = M + 104 + 26;
  text(ar ? 'تقرير صحة الورقة' : 'Paper health report', X(afterMark), 56, { size: 44, weight: 700, color: '#FFFFFF' });
  text(ar ? 'Paper health report' : 'تقرير صحة الورقة', X(afterMark), 118, { size: 24, weight: 400, color: C.gold });
  text(t(APP_NAME), X(W - M), 62, { size: 22, weight: 600, color: '#FFFFFF', end: true });
  text(report.date, X(W - M), 98, { size: 20, color: '#FFFFFFCC', end: true });

  // The paper.
  let y = 236;
  font(34, 700);
  const titleLines = wrap(ctx, report.title, W - 2 * M).slice(0, 3);
  for (const l of titleLines) {
    // An English title stays left to right inside an Arabic report.
    ctx.direction = ARABIC.test(l) ? 'rtl' : 'ltr';
    ctx.textAlign = ar ? 'right' : 'left';
    ctx.fillStyle = C.ink;
    ctx.fillText(l, X(M), y);
    y += 46;
  }
  const meta = [t(report.kind), t(report.design), ar ? `${report.words.toLocaleString('en')} كلمة بدون المراجع` : `${report.words.toLocaleString('en')} words without references`].filter(Boolean).join('  ·  ');
  text(meta, X(M), y + 4, { size: 22, color: C.muted });
  y += 58;

  // Overall score.
  const [tone, toneBg] = TONE[report.overallState];
  const cy = y + 120;
  const r = 104;
  const cx = ar ? W - M - r : M + r;
  ctx.lineWidth = 22; ctx.lineCap = 'round';
  ctx.strokeStyle = C.noneBg; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  if (report.overall != null) {
    ctx.strokeStyle = tone; ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * Math.max(report.overall, 1)) / 100); ctx.stroke();
  }
  ctx.textAlign = 'center'; ctx.direction = 'ltr'; ctx.fillStyle = C.ink;
  font(70, 700); ctx.fillText(report.overall == null ? '–' : String(report.overall), cx, cy - 48);
  font(22, 400); ctx.fillStyle = C.muted; ctx.direction = ar ? 'rtl' : 'ltr'; ctx.fillText(ar ? 'من 100' : 'out of 100', cx, cy + 34);
  const sx = M + 2 * r + 48;
  font(22, 700);
  const label = t(STATE_LABEL[report.overallState]);
  const lw = ctx.measureText(label).width + 40;
  ctx.fillStyle = toneBg; roundRect(ctx, X(sx, lw), cy - 92, lw, 46, 23); ctx.fill();
  text(label, X(sx + 20), cy - 80, { size: 22, weight: 700, color: tone });
  text(ar ? `${report.checked} من ${report.total || report.parts.length} فحوص أُجريت` : `${report.checked} of ${report.total || report.parts.length} scored parts`, X(sx), cy - 28, { size: 34, weight: 700 });
  font(20);
  const why = ar
    ? 'متوسط الفحوص التي أُجريت. الفحص الذي لم يُجرَ يُستبعد ولا يُحسب ناجحًا أبدًا.'
    : 'Screening indicator, not scientific validity or publication readiness. Incomplete parts are omitted.';
  wrap(ctx, why, W - M - sx).forEach((l, i) => text(l, X(sx), cy + 22 + i * 30, { size: 20, color: C.muted }));
  y = cy + r + 44;

  // The four parts, two by two.
  const gap = 26;
  const cw = (W - 2 * M - gap) / 2;
  const ch = 330;
  report.parts.forEach((p, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const left = M + col * (cw + gap);
    const top = y + row * (ch + gap);
    const bx = X(left, cw);
    const [pc] = TONE[p.state];
    ctx.fillStyle = C.wash; roundRect(ctx, bx, top, cw, ch, 22); ctx.fill();
    ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = pc; roundRect(ctx, ar ? bx + cw - 8 : bx, top + 22, 8, 60, 4); ctx.fill();
    const pad = 30;
    text(t(p), X(left + pad), top + 24, { size: 30, weight: 700 });
    const score = p.percent != null ? `${p.percent}` : '–';
    text(score, X(left + cw - pad), top + 18, { size: 44, weight: 700, color: pc, end: true });
    text(t(STATE_LABEL[p.state]), X(left + pad), top + 66, { size: 19, weight: 600, color: pc });
    // Score bar.
    const barY = top + 104;
    const barW = cw - 2 * pad;
    ctx.fillStyle = C.noneBg; roundRect(ctx, X(left + pad, barW), barY, barW, 10, 5); ctx.fill();
    if (p.percent != null) {
      const fw = Math.max(10, (barW * p.percent) / 100);
      ctx.fillStyle = pc; roundRect(ctx, X(left + pad, fw), barY, fw, 10, 5); ctx.fill();
    }
    let ly = barY + 32;
    const maxY = top + ch - 20;
    for (const l of p.lines) {
      font(20);
      const parts = wrap(ctx, t(l), barW - 26);
      if (ly + parts.length * 28 > maxY) break;
      const [dot] = TONE[l.tone || ''];
      ctx.fillStyle = l.tone ? dot : C.line;
      ctx.beginPath(); ctx.arc(X(left + pad + 6), ly + 13, 6, 0, Math.PI * 2); ctx.fill();
      parts.forEach((s, k) => text(s, X(left + pad + 24), ly + k * 28, { size: 20, color: C.ink }));
      ly += parts.length * 28 + 8;
    }
  });
  y += 2 * ch + gap + 34;

  // Next steps.
  const footTop = H - 176;
  if (report.next.length) {
    text(ar ? 'الخطوات التالية' : 'Next steps', X(M), y, { size: 28, weight: 700 });
    y += 46;
    report.next.forEach((n, i) => {
      font(21);
      const lines = wrap(ctx, t(n), W - 2 * M - 54);
      if (y + lines.length * 30 > footTop - 16) return;
      ctx.fillStyle = C.brand; ctx.beginPath(); ctx.arc(X(M + 16), y + 14, 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#FFFFFF'; ctx.textAlign = 'center'; ctx.direction = 'ltr'; font(18, 700); ctx.fillText(String(i + 1), X(M + 16), y + 3);
      lines.forEach((s, k) => text(s, X(M + 50), y + k * 30, { size: 21 }));
      y += lines.length * 30 + 14;
    });
  }

  // Footer: who made it, where to get it, and what the numbers are.
  ctx.fillStyle = C.wash; ctx.fillRect(0, footTop, W, H - footTop);
  ctx.fillStyle = C.gold; ctx.fillRect(0, footTop, W, 4);
  const qs = 128;
  drawQr(ctx, APP_URL, X(W - M - qs, qs), footTop + 24, qs);
  const fx = M;
  const fw = W - 2 * M - qs - 30;
  text(ar ? `فُحص بـ${APP_NAME.ar} (${APP_NAME.en})` : `Checked with ${APP_NAME.en}`, X(fx), footTop + 30, { size: 24, weight: 700, color: C.brand });
  // The link reads left to right in both languages.
  font(22, 600); ctx.fillStyle = C.ink; ctx.direction = 'ltr'; ctx.textAlign = ar ? 'right' : 'left';
  ctx.fillText(APP_URL.replace('https://', ''), X(fx), footTop + 66);
  font(17);
  const note = ar
    ? 'كل رقم من فحوص أُجريت في التطبيق على هذه الورقة. فحص الأصالة فحص تشابه مقابل مصادر مفتوحة وليس حكمًا بالسرقة العلمية. امسح الرمز لتجرّب التطبيق مجانًا.'
    : 'Every figure comes from checks the app ran on this paper. The originality figure is a similarity screen against open sources, not a plagiarism verdict. Scan the code to try the app free.';
  wrap(ctx, note, fw).slice(0, 3).forEach((l, i) => text(l, X(fx), footTop + 104 + i * 24, { size: 17, color: C.muted }));
  return canvas;
}

export async function paperHealthPng(report, lang) {
  const canvas = await drawPaperHealth(report, lang);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

export async function paperHealthPdf(report, lang) {
  const canvas = await drawPaperHealth(report, lang);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
  const jpeg = new Uint8Array(await blob.arrayBuffer());
  return new Blob([jpegPagesPdf([{ jpeg, width: W, height: H }], 210, 297)], { type: 'application/pdf' });
}
