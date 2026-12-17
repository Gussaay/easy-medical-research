// Turns what can go wrong while a file is read into words the user can act on,
// so an upload never fails without a message. Used by every upload of a paper or data file.
const STALE = /dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError|Failed to fetch/i;

export const READ_LIMIT_MS = 120000;

export function uploadError(e, L = (en) => en) {
  const msg = String(e?.message ?? e ?? '');
  if (e?.name === 'UploadTimeout') return L('Reading this file is taking too long, so I stopped. Try again, or save it as a smaller PDF or as Word.', 'قراءة الملف تستغرق وقتًا طويلًا فتوقفت. حاول مجددًا، أو احفظه PDF أصغر أو Word.');
  if (STALE.test(msg)) return L('The app was updated while you worked, so this upload did not go through. Reload the page and upload the file again.', 'تحدّث التطبيق أثناء عملك، فلم يكتمل الرفع. أعد تحميل الصفحة وارفع الملف مجددًا.');
  if (/quota|QuotaExceeded/i.test(msg)) return L('This device is out of storage space, so the file was not saved. Free some space and upload it again.', 'مساحة التخزين على هذا الجهاز ممتلئة فلم يُحفظ الملف. وفّر مساحة وارفعه مجددًا.');
  if (/password|encrypted/i.test(msg)) return L('This PDF is locked with a password. Save an unlocked copy and upload that.', 'ملف PDF هذا مقفول بكلمة مرور. احفظ نسخة غير مقفولة وارفعها.');
  if (/Invalid PDF|InvalidPDF|bad XRef|corrupt/i.test(msg)) return L('This PDF looks damaged and could not be read. Save it again or upload it as Word.', 'ملف PDF يبدو تالفًا ولم أستطع قراءته. احفظه مجددًا أو ارفعه كملف Word.');
  return msg || L('The upload did not go through. Try again.', 'لم يكتمل الرفع. حاول مجددًا.');
}

export const isStaleApp = (e) => STALE.test(String(e?.message ?? e ?? ''));

export function withLimit(promise, ms = READ_LIMIT_MS) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => { const err = new Error('Upload took too long'); err.name = 'UploadTimeout'; reject(err); }, ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}
