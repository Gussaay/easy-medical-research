import { useState } from 'react';
import { Image as ImageIcon, Loader2, Share2, Download } from 'lucide-react';
import { shareCardSvg, cardFileName, CARD_W, CARD_H } from '../lib/shareCard.js';
import { svgToCanvas } from '../lib/figureExport.js';
import { saveToDevice, shareFile } from '../lib/saveFile.js';

// 1200 × 630 drawn at twice the size, so the picture stays sharp on phones.
async function cardPng(svg) {
  const widthMm = (CARD_W * 25.4) / 300;
  const heightMm = (CARD_H * 25.4) / 300;
  const canvas = await svgToCanvas({ svg, widthMm, heightMm }, 600);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture could not be made.'))), 'image/png'));
}

/** "Share card" for one paper: a picture with its title, journal, design and checks. */
export default function ShareCard({ paper, ar = false }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const L = (en, a) => (ar ? a : en);
  const svg = open ? shareCardSvg(paper, { ar }) : '';

  const run = async (kind) => {
    setBusy(kind); setNote('');
    try {
      const blob = await cardPng(svg);
      const name = cardFileName(paper);
      setNote(kind === 'share' ? await shareFile(blob, name, paper.title) : await saveToDevice(blob, name));
    } catch (e) { setNote(e.message || L('The picture could not be made.', 'تعذّر إنشاء الصورة.')); }
    setBusy('');
  };

  if (!open) {
    return (
      <button className="btn-soft min-h-[40px] px-3 text-sm" onClick={() => setOpen(true)}>
        <ImageIcon size={16} /> {L('Share card', 'بطاقة للمشاركة')}
      </button>
    );
  }
  return (
    <div className="w-full space-y-2 rounded-2xl bg-brand-50/60 p-3">
      <p className="eyebrow">{L('Share card: only what this record holds', 'بطاقة للمشاركة: ما في السجل فقط')}</p>
      <img className="w-full rounded-xl border border-slate-200" alt={L('Share card preview', 'معاينة البطاقة')}
        src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} />
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary min-h-[40px] px-3 text-sm" disabled={Boolean(busy)} onClick={() => run('share')}>
          {busy === 'share' ? <Loader2 size={16} className="animate-spin" /> : <Share2 size={16} />} {L('Share', 'مشاركة')}
        </button>
        <button className="btn-soft min-h-[40px] px-3 text-sm" disabled={Boolean(busy)} onClick={() => run('save')}>
          {busy === 'save' ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} {L('Save picture', 'احفظ الصورة')}
        </button>
        <button className="btn-soft min-h-[40px] px-3 text-sm" onClick={() => setOpen(false)}>{L('Close', 'إغلاق')}</button>
      </div>
      {note && <p className="text-sm font-semibold text-brand-800">{note}</p>}
    </div>
  );
}
