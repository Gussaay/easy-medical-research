export function patientData(text) {
  const t = String(text || '');
  if (/(?:^|[|,;\t])\s*(?:patient[ _-]+(?:full[ _-]+)?name|medical[ _-]+record[ _-]+number|MRN|patient[ _-]+(?:phone|address|email))\s*(?:[|,;\t]|$)/im.test(t)) return 'patient identifier column';
  if (/\b(MRN|medical record|hospital (no|number)|file (no|number)|patient id)\b\s*[:#]?\s*\w*\d/i.test(t)) return 'record number';
  if (/(رقم الملف|رقم المريض|الرقم الوطني)\s*[:#]?\s*[\d٠-٩]/.test(t)) return 'record number';
  if (/(\+?249|\+?20|\b0)\s?\d{2}[\s-]?\d{3}[\s-]?\d{4}\b/.test(t) || /\+\d{1,3}[\s-]?\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}/.test(t)) return 'phone number';
  if (/\b(DOB|date of birth|born on)\b\s*[:#]?\s*\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}/i.test(t) || /تاريخ الميلاد\s*[:]?\s*[\d٠-٩]/.test(t)) return 'date of birth';
  if (/\b(patient|pt|baby|child)\s*(name)?\s*[:-]\s*[A-Z][a-z]+\s+[A-Z][a-z]+/.test(t) || /(اسم المريض|اسم الطفل)\s*[:-]\s*\S+/.test(t)) return 'patient name';
  if (/\b(?:patient(?:[ _-]+full)?[ _-]+name|patient[ _-]+(?:id|identifier|phone|address|email)|(?:medical[ _-]+record|hospital[ _-]+record)[ _-]+(?:number|no\.?|id)|MRN)\s*[:=]\s*(?!\[(?:redacted|removed|unknown|name|id|identifier)\]|redacted\b|anonymous\b|unknown\b|not collected\b)[^\s,;\n]+/i.test(t)) return 'patient identifier';
  return '';
}

/** Pure request gate. Attestation is deliberately not described as anonymisation. */
export function textConsentIssue(text, dataConsent, max = 1500) {
  const pd = patientData(text);
  if (pd) return { ok: false, code: 'invalid-argument', reason: 'patient-data', detail: pd };
  if (dataConsent !== true) return { ok: false, code: 'failed-precondition', reason: 'data-consent-required' };
  if (typeof text !== 'string' || !text.trim()) return { ok: false, code: 'invalid-argument', reason: 'empty-question' };
  if (text.length > max) return { ok: false, code: 'invalid-argument', reason: 'too-long' };
  return null;
}

export function aiInputIssue(data, max) {
  const issue = textConsentIssue(data?.prompt, data?.dataConsent, max);
  if (!issue) return null;
  const message = {
    'data-consent-required': 'AI consent required. Approve sending authorised de-identified text in the app first.',
    'empty-question': 'Nothing to ask.',
    'too-long': 'too long',
    'patient-data': 'Possible identifiable patient information. Remove identifiers before using AI.',
  }[issue.reason];
  return { code: issue.code, message };
}
