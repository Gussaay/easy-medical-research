// Counts that read naturally in English and Arabic: "1 paper" not "1 papers",
// and the Arabic dual and plural forms (ورقة واحدة، ورقتان، 3 أوراق، 11 ورقة).
export function countOf(n, en = ['item', 'items'], ar = null, arabic = false) {
  const num = Number(n) || 0;
  if (arabic && ar) {
    const [one, two, few, many] = ar;
    if (num === 1) return one;
    if (num === 2) return two;
    const mod = num % 100;
    if (mod >= 3 && mod <= 10) return `${num} ${few}`;
    return `${num} ${many}`;
  }
  return `${num} ${num === 1 ? en[0] : en[1]}`;
}

export const PAPER_EN = ['paper', 'papers'];
export const PAPER_AR = ['ورقة واحدة', 'ورقتان', 'أوراق', 'ورقة'];

export function countPapers(n, arabic = false) {
  return countOf(n, PAPER_EN, PAPER_AR, arabic);
}
