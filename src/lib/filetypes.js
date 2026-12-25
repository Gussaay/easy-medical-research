// What the phone's file picker offers. Android knows a file by its type, not its ending, and has
// no type for an SPSS .sav: it hands it over as a plain "octet-stream", so a list of endings
// alone showed the file greyed out (Dr Qusay, 25 Dec 2026). What is picked is then checked by
// its first bytes, so a file that cannot work is refused with a reason.
export const DATA_ACCEPT = ['.sav', '.xlsx', '.xls', '.csv',
  'application/x-spss-sav', 'application/x-spss', 'application/octet-stream',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel',
  'text/csv', 'text/comma-separated-values'].join(',');

export const PAPER_ACCEPT = ['.docx', '.pdf', '.txt', '.md', 'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain', 'text/markdown'].join(',');

/** 'sav' | 'zsav' | 'xlsx' | 'xls' | 'csv' | '' from the name and the first bytes. */
export function dataKind(name, buffer) {
  const b = new Uint8Array(buffer.slice(0, 8));
  const head = String.fromCharCode(...b);
  const ext = (String(name || '').match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
  if (head.startsWith('$FL2')) return 'sav';
  if (head.startsWith('$FL3')) return 'zsav';
  if (head.startsWith('PK')) return ['docx', 'pptx', 'zip', 'apk'].includes(ext) ? '' : 'xlsx';
  if (b[0] === 0xD0 && b[1] === 0xCF) return ['doc', 'ppt'].includes(ext) ? '' : 'xls';
  return ext === 'csv' || ext === 'xls' ? ext : '';
}
