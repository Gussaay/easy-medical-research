// Request-bound consent attestation, not a substitute for de-identification or
// institutional approval. Pure so it can be tested without Firebase.
export function aiInputIssue(data, max) {
  if (data?.dataConsent !== true) return { code: 'failed-precondition', message: 'AI consent required. Approve sending authorised de-identified text in the app first.' };
  if (typeof data.prompt !== 'string' || !data.prompt.trim()) return { code: 'invalid-argument', message: 'Nothing to ask.' };
  if (data.prompt.length > max) return { code: 'invalid-argument', message: 'too long' };
  if (/\b(?:patient(?:[ _-]+(?:full))?[ _-]+name|patient[ _-]+(?:id|identifier|phone|address|email)|(?:medical[ _-]+record|hospital[ _-]+record)[ _-]+(?:number|no\.?|id)|MRN)\s*[:=]\s*(?!\[|redacted\b|anonymous\b|unknown\b|not collected\b)[^\s,;\n]+/i.test(data.prompt)) return { code: 'invalid-argument', message: 'Possible identifiable patient information. Remove identifiers before using AI.' };
  return null;
}
