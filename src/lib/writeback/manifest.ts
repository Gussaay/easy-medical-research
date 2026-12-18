// The manifest: what the write-back is allowed to touch, and proof it has not moved.
//
// A manifest records the SHA-256 of the whole .docx and of every target
// paragraph (its XML and the text it reads as). A revision is applied only
// against a manifest, so the model can never edit outside the authorised
// scope, and the write is refused when the file or a paragraph has changed
// underneath it.

import { unzipSync } from 'fflate';
import { sha256Hex } from './sha256.ts';
import { collectParagraphs } from './document.ts';
import type { ParagraphModel } from './document.ts';
import { parseXml } from './xml.ts';
import { WritebackError } from './errors.ts';

export const MANIFEST_SCHEMA = 'easy-research.writeback.v1';

export type ManifestParagraph = {
  id: string;
  path: string;
  /** the paragraph as it reads with every existing change accepted */
  text: string;
  textSha256: string;
  xmlSha256: string;
  /** set when the paragraph can never be revised safely */
  refused: { code: string; message: string } | null;
};

export type WritebackManifest = {
  schema: typeof MANIFEST_SCHEMA;
  createdAt: string;
  author: string;
  source: { sha256: string; byteSize: number; parts: string[] };
  paragraphs: ManifestParagraph[];
};

export type LoadedDocument = {
  parts: Record<string, Uint8Array>;
  partNames: string[];
  documentXml: string;
  hadBom: boolean;
  paragraphs: ParagraphModel[];
  sha256: string;
};

const DOCUMENT_PART = 'word/document.xml';
const decoder = new TextDecoder('utf-8');
const encoder = new TextEncoder();

export function encodePart(text: string, hadBom: boolean): Uint8Array {
  return encoder.encode(hadBom ? `\uFEFF${text}` : text);
}

/** Unzip the package and read the main document part. */
export function loadDocx(docx: Uint8Array): LoadedDocument {
  let parts: Record<string, Uint8Array>;
  try {
    parts = unzipSync(docx);
  } catch (error) {
    throw new WritebackError('NOT_A_DOCX', 'The file is not a readable .docx package.', { cause: String(error) });
  }
  const partNames = Object.keys(parts);
  const raw = parts[DOCUMENT_PART];
  if (!raw) {
    throw new WritebackError('NO_DOCUMENT_XML', 'The package has no word/document.xml part.');
  }
  const decoded = decoder.decode(raw);
  const hadBom = decoded.charCodeAt(0) === 0xfeff;
  const documentXml = hadBom ? decoded.slice(1) : decoded;
  const paragraphs = collectParagraphs(parseXml(documentXml), documentXml);
  return {
    parts, partNames, documentXml, hadBom, paragraphs, sha256: sha256Hex(docx),
  };
}

/** Hash of the paragraph's own XML, the strongest record of "this is the paragraph you read". */
export function paragraphXmlSha(paragraph: ParagraphModel, documentXml: string): string {
  return sha256Hex(documentXml.slice(paragraph.node.start, paragraph.node.end));
}

/** Record every paragraph of a document, so a revision can be checked against it later. */
export function buildManifest(
  docx: Uint8Array,
  options: { author?: string; now?: Date } = {},
): WritebackManifest {
  const loaded = loadDocx(docx);
  const paragraphs: ManifestParagraph[] = loaded.paragraphs.map((p) => ({
    id: p.id,
    path: p.path,
    text: p.accepted,
    textSha256: sha256Hex(p.accepted),
    xmlSha256: paragraphXmlSha(p, loaded.documentXml),
    refused: p.refusal ? { code: p.refusal.code, message: p.refusal.message } : null,
  }));
  return {
    schema: MANIFEST_SCHEMA,
    createdAt: (options.now ?? new Date()).toISOString(),
    author: options.author ?? 'Easy Research Assistant',
    source: {
      sha256: loaded.sha256,
      byteSize: docx.byteLength,
      parts: loaded.partNames,
    },
    paragraphs,
  };
}

/**
 * Check a manifest against a file before anything is written.
 * Throws WritebackError when the manifest does not describe this file.
 */
export function verifyManifest(docx: Uint8Array, manifest: WritebackManifest): LoadedDocument {
  if (!manifest || manifest.schema !== MANIFEST_SCHEMA || !Array.isArray(manifest.paragraphs)) {
    throw new WritebackError('MANIFEST_INVALID', `The manifest is not a ${MANIFEST_SCHEMA} record.`);
  }
  if (!manifest.source || typeof manifest.source.sha256 !== 'string') {
    throw new WritebackError('MANIFEST_INVALID', 'The manifest does not record the file hash.');
  }
  const loaded = loadDocx(docx);
  if (loaded.sha256 !== manifest.source.sha256) {
    throw new WritebackError(
      'FILE_CHANGED',
      'The file changed after the manifest was made, so nothing was written. Read the document again and redo the revision.',
      { expected: manifest.source.sha256, actual: loaded.sha256 },
    );
  }
  const live = new Set(loaded.paragraphs.map((p) => p.id));
  const missing = manifest.paragraphs.filter((p) => !live.has(p.id)).map((p) => p.id);
  if (missing.length) {
    throw new WritebackError(
      'MANIFEST_INVALID',
      'The manifest names paragraphs this document does not have.',
      { missing },
    );
  }
  return loaded;
}
