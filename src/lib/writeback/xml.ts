// A small, offset-preserving XML reader for WordprocessingML.
//
// Why not a DOM: the write-back may only touch the paragraphs it was
// authorised to touch, so every other byte of document.xml has to survive
// unchanged, including the namespace declarations on the root element. A
// parser that re-serialises a tree drops declarations it did not use (that is
// exactly the defect that makes Word show "unreadable content") and reorders
// attributes. This reader keeps source offsets for every node, so callers can
// copy untouched ranges verbatim and splice only what they mean to change.

export type XmlElement = {
  kind: 'element';
  /** qualified name, e.g. `w:p` */
  name: string;
  prefix: string;
  local: string;
  /** raw attribute text between the name and `>` or `/>` */
  attrsRaw: string;
  selfClosing: boolean;
  children: XmlNode[];
  /** offset of the opening `<` */
  start: number;
  /** offset just past the opening tag's `>` */
  openEnd: number;
  /** offset just past the closing `>` */
  end: number;
};

export type XmlText = { kind: 'text'; raw: string; start: number; end: number };
export type XmlOther = { kind: 'other'; raw: string; start: number; end: number };
export type XmlNode = XmlElement | XmlText | XmlOther;

export class XmlError extends Error {}

function findTagEnd(src: string, from: number): number {
  let quote = '';
  for (let i = from; i < src.length; i += 1) {
    const c = src[i];
    if (quote) {
      if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === '>') return i;
  }
  return -1;
}

export function prefixOf(name: string): string {
  const i = name.indexOf(':');
  return i < 0 ? '' : name.slice(0, i);
}

export function localName(name: string): string {
  const i = name.indexOf(':');
  return i < 0 ? name : name.slice(i + 1);
}

/** Parse a document and return its root element. Throws XmlError when malformed. */
export function parseXml(source: string): XmlElement {
  const n = source.length;
  const stack: XmlElement[] = [];
  let root: XmlElement | null = null;
  let i = 0;

  const append = (node: XmlNode): void => {
    const top = stack[stack.length - 1];
    if (top) {
      top.children.push(node);
      return;
    }
    if (node.kind === 'element') {
      if (root) throw new XmlError('document has more than one root element');
      root = node;
    }
  };

  while (i < n) {
    const lt = source.indexOf('<', i);
    if (lt < 0) {
      append({ kind: 'text', raw: source.slice(i), start: i, end: n });
      break;
    }
    if (lt > i) append({ kind: 'text', raw: source.slice(i, lt), start: i, end: lt });

    if (source.startsWith('<!--', lt)) {
      const e = source.indexOf('-->', lt + 4);
      if (e < 0) throw new XmlError('unterminated comment');
      append({ kind: 'other', raw: source.slice(lt, e + 3), start: lt, end: e + 3 });
      i = e + 3;
      continue;
    }
    if (source.startsWith('<![CDATA[', lt)) {
      const e = source.indexOf(']]>', lt + 9);
      if (e < 0) throw new XmlError('unterminated CDATA section');
      append({ kind: 'other', raw: source.slice(lt, e + 3), start: lt, end: e + 3 });
      i = e + 3;
      continue;
    }
    if (source.startsWith('<?', lt)) {
      const e = source.indexOf('?>', lt + 2);
      if (e < 0) throw new XmlError('unterminated processing instruction');
      append({ kind: 'other', raw: source.slice(lt, e + 2), start: lt, end: e + 2 });
      i = e + 2;
      continue;
    }
    if (source.startsWith('<!', lt)) {
      const e = source.indexOf('>', lt + 2);
      if (e < 0) throw new XmlError('unterminated declaration');
      append({ kind: 'other', raw: source.slice(lt, e + 1), start: lt, end: e + 1 });
      i = e + 1;
      continue;
    }
    if (source.startsWith('</', lt)) {
      const e = source.indexOf('>', lt + 2);
      if (e < 0) throw new XmlError('unterminated end tag');
      const name = source.slice(lt + 2, e).trim();
      const top = stack.pop();
      if (!top || top.name !== name) {
        throw new XmlError(`mismatched end tag </${name}>${top ? ` for <${top.name}>` : ' with no open element'}`);
      }
      top.end = e + 1;
      i = e + 1;
      continue;
    }

    const gt = findTagEnd(source, lt + 1);
    if (gt < 0) throw new XmlError('unterminated start tag');
    const selfClosing = source[gt - 1] === '/';
    const inner = source.slice(lt + 1, selfClosing ? gt - 1 : gt);
    const m = /^([^\s/>]+)/.exec(inner);
    if (!m) throw new XmlError('start tag without a name');
    const name = m[1];
    const el: XmlElement = {
      kind: 'element',
      name,
      prefix: prefixOf(name),
      local: localName(name),
      attrsRaw: inner.slice(name.length),
      selfClosing,
      children: [],
      start: lt,
      openEnd: gt + 1,
      end: selfClosing ? gt + 1 : -1,
    };
    append(el);
    if (!selfClosing) stack.push(el);
    i = gt + 1;
  }

  if (stack.length) throw new XmlError(`unclosed element <${stack[stack.length - 1].name}>`);
  if (!root) throw new XmlError('document has no root element');
  return root;
}

export function childElements(node: XmlElement): XmlElement[] {
  const out: XmlElement[] = [];
  for (const child of node.children) if (child.kind === 'element') out.push(child);
  return out;
}

export function* walkElements(node: XmlElement): Generator<XmlElement> {
  yield node;
  for (const child of childElements(node)) yield* walkElements(child);
}

export function findChild(node: XmlElement, local: string): XmlElement | null {
  for (const child of childElements(node)) if (child.local === local) return child;
  return null;
}

const attrCache = new Map<string, RegExp>();

function attrRe(qname: string): RegExp {
  let re = attrCache.get(qname);
  if (!re) {
    const escaped = qname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    re = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
    attrCache.set(qname, re);
  }
  return re;
}

/** Read an attribute from a raw attribute string, or null when absent. */
export function getAttr(attrsRaw: string, qname: string): string | null {
  const m = attrRe(qname).exec(attrsRaw);
  if (!m) return null;
  return m[1] ?? m[2] ?? '';
}

const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeEntities(raw: string): string {
  if (!raw.includes('&')) return raw;
  return raw.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (all: string, body: string) => {
    if (body[0] === '#') {
      const hex = body[1] === 'x' || body[1] === 'X';
      const cp = hex ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff) return all;
      return String.fromCodePoint(cp);
    }
    const named = NAMED_ENTITIES[body];
    return named === undefined ? all : named;
  });
}

export function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** The decoded text content of a leaf element such as `w:t`. */
export function elementText(node: XmlElement, src: string): string {
  if (node.selfClosing) return '';
  const closeLen = node.name.length + 3; // `</name>`
  return decodeEntities(src.slice(node.openEnd, node.end - closeLen));
}

/** Namespaces declared on the root element: prefix -> URI (`''` is the default). */
export function declaredNamespaces(root: XmlElement): Map<string, string> {
  const out = new Map<string, string>();
  const re = /xmlns(?::([A-Za-z0-9_.-]+))?\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m = re.exec(root.attrsRaw);
  while (m) {
    out.set(m[1] ?? '', m[2] ?? m[3] ?? '');
    m = re.exec(root.attrsRaw);
  }
  return out;
}

/** Every namespace prefix referenced by an element or attribute name in the tree. */
export function usedPrefixes(root: XmlElement): Set<string> {
  const out = new Set<string>();
  for (const el of walkElements(root)) {
    if (el.prefix) out.add(el.prefix);
    const re = /([A-Za-z0-9_.-]+(?::[A-Za-z0-9_.-]+)?)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let m = re.exec(el.attrsRaw);
    while (m) {
      const name = m[1];
      if (!name.startsWith('xmlns')) {
        const prefix = prefixOf(name);
        if (prefix) out.add(prefix);
      }
      m = re.exec(el.attrsRaw);
    }
  }
  return out;
}

/** Prefixes named by `mc:Ignorable`, which must also be declared. */
export function ignorablePrefixes(root: XmlElement): string[] {
  const value = getAttr(root.attrsRaw, 'mc:Ignorable');
  if (!value) return [];
  return value.split(/\s+/).filter(Boolean);
}

export const KNOWN_NAMESPACES: Record<string, string> = {
  xml: 'http://www.w3.org/XML/1998/namespace',
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  m: 'http://schemas.openxmlformats.org/officeDocument/2006/math',
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  wp14: 'http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing',
  w14: 'http://schemas.microsoft.com/office/word/2010/wordml',
  w15: 'http://schemas.microsoft.com/office/word/2012/wordml',
  w16se: 'http://schemas.microsoft.com/office/word/2015/wordml/symex',
  w16cid: 'http://schemas.microsoft.com/office/word/2016/wordml/cid',
  w16: 'http://schemas.microsoft.com/office/word/2018/wordml',
  w16cex: 'http://schemas.microsoft.com/office/word/2018/wordml/cex',
  w16sdtdh: 'http://schemas.microsoft.com/office/word/2020/wordml/sdtdatahash',
  w16du: 'http://schemas.microsoft.com/office/word/2023/wordml/word16du',
  w10: 'urn:schemas-microsoft-com:office:word',
  wne: 'http://schemas.microsoft.com/office/word/2006/wordml',
  mc: 'http://schemas.openxmlformats.org/markup-compatibility/2006',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
  v: 'urn:schemas-microsoft-com:vml',
  o: 'urn:schemas-microsoft-com:office:office',
  wps: 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape',
  wpg: 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup',
  cx: 'http://schemas.microsoft.com/office/drawing/2014/chartex',
  dgm: 'http://schemas.openxmlformats.org/drawingml/2006/diagram',
};
