export type PiiCategory = 'phone' | 'email' | 'address' | 'personal_id' | 'financial';

export const PII_PLACEHOLDERS: Record<PiiCategory, string> = {
  phone: '[PHONE NUMBER]',
  email: '[EMAIL ADDRESS]',
  address: '[PERSONAL ADDRESS]',
  personal_id: '[PERSONAL ID]',
  financial: '[FINANCIAL ACCOUNT]',
};

export interface PiiDetectionMatch {
  category: PiiCategory;
  placeholder: string;
  start: number;
  end: number;
}

export interface PiiScanResult {
  redactedText: string;
  matches: PiiDetectionMatch[];
  counts: Record<PiiCategory, number>;
  totalMatches: number;
  engineAvailable: boolean;
}

export class LocalPiiUnavailableError extends Error {
  constructor(message = 'Local on-device PII engine is unavailable.') {
    super(message);
    this.name = 'LocalPiiUnavailableError';
  }
}

export function isLocalPiiEngineAvailable(simulateUnavailable = false): boolean {
  if (simulateUnavailable) return false;
  return typeof RegExp === 'function' && typeof String.prototype.replace === 'function';
}

function luhnValid(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number.parseInt(digits.charAt(i), 10);
    if (Number.isNaN(digit)) return false;
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

interface CandidateSpan {
  category: PiiCategory;
  start: number;
  end: number;
}

const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}\b/g;

// Phone numbers: international (+1, +91, etc.) or parenthesized area codes / separated groups
// Avoids plain timestamps (12:34), standalone 4-digit years, or version numbers (v1.2.3).
const PHONE_REGEX =
  /(?<![\w])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,5}\)[\s.-]?|\b\d{3,5}[\s.-])\d{3,4}[\s.-]?\d{3,4}(?![\w])/g;

// Personal IDs: US SSN, Indian PAN, Aadhaar (xxxx xxxx xxxx), or explicitly labeled ID/Passport numbers
const SSN_REGEX = /\b(?!000|666|9\d{2})\d{3}[- ](?!00)\d{2}[- ](?!0000)\d{4}\b/g;
const PAN_REGEX = /\b[A-Z]{5}\d{4}[A-Z]\b/g;
const AADHAAR_REGEX = /\b[2-9]\d{3}[\s-]\d{4}[\s-]\d{4}\b/g;
const LABELED_ID_REGEX =
  /\b(?:passport|national\s*id|driver'?s?\s*licen[cs]e|tax\s*id|ssn)\s*(?:number|no\.?|#|:)?\s*[:#-]?\s*([A-Z0-9-]{6,18})\b/gi;

// Financial: IBAN, credit/debit card candidates (verified by Luhn), or labeled bank/routing account numbers
const CARD_CANDIDATE_REGEX = /(?<![\w-])(?:\d[ -]*?){13,19}(?![\w-])/g;
const IBAN_REGEX = /\b[A-Z]{2}\d{2}[A-Z0-9]{11,26}\b/g;
const LABELED_BANK_REGEX =
  /\b(?:bank\s*account|account\s*(?:number|no\.?)|routing\s*(?:number|no\.?)|ifsc|swift)\s*(?:#|:|is)?\s*([A-Z0-9-]{6,22})\b/gi;

// Physical addresses: street number + street name + street suffix (+ optional apt/city/state/zip)
const STREET_ADDRESS_REGEX =
  /\b\d{1,6}\s+(?:[A-Za-z0-9.'-]+\s+){1,5}(?:Street|St\.?|Avenue|Ave\.?|Road|Rd\.?|Boulevard|Blvd\.?|Drive|Dr\.?|Lane|Ln\.?|Way|Court|Ct\.?|Circle|Parkway|Pkwy\.?)(?:,?\s*(?:Apt|Suite|Ste|Unit|Floor|Fl)\.?\s*[A-Za-z0-9-]+)?(?:,\s*[A-Za-z.\s]{2,30})?(?:,\s*[A-Z]{2}\s*\d{5}(?:-\d{4})?)?(?=$|[,.;!\s])/gi;

function collectMatches(text: string): CandidateSpan[] {
  const spans: CandidateSpan[] = [];

  for (const m of text.matchAll(EMAIL_REGEX)) {
    if (m.index !== undefined) {
      spans.push({ category: 'email', start: m.index, end: m.index + m[0].length });
    }
  }

  for (const m of text.matchAll(SSN_REGEX)) {
    if (m.index !== undefined) {
      spans.push({ category: 'personal_id', start: m.index, end: m.index + m[0].length });
    }
  }

  for (const m of text.matchAll(PAN_REGEX)) {
    if (m.index !== undefined) {
      spans.push({ category: 'personal_id', start: m.index, end: m.index + m[0].length });
    }
  }

  for (const m of text.matchAll(AADHAAR_REGEX)) {
    if (m.index !== undefined) {
      spans.push({ category: 'personal_id', start: m.index, end: m.index + m[0].length });
    }
  }

  for (const m of text.matchAll(LABELED_ID_REGEX)) {
    if (m.index !== undefined) {
      const token = m[1];
      if (token) {
        const offset = m[0].lastIndexOf(token);
        const start = m.index + Math.max(0, offset);
        spans.push({ category: 'personal_id', start, end: start + token.length });
      }
    }
  }

  for (const m of text.matchAll(IBAN_REGEX)) {
    if (m.index !== undefined) {
      spans.push({ category: 'financial', start: m.index, end: m.index + m[0].length });
    }
  }

  for (const m of text.matchAll(CARD_CANDIDATE_REGEX)) {
    if (m.index !== undefined) {
      const digitsOnly = m[0].replace(/\D/g, '');
      if (luhnValid(digitsOnly)) {
        spans.push({ category: 'financial', start: m.index, end: m.index + m[0].length });
      }
    }
  }

  for (const m of text.matchAll(LABELED_BANK_REGEX)) {
    if (m.index !== undefined) {
      const token = m[1];
      if (token) {
        const offset = m[0].lastIndexOf(token);
        const start = m.index + Math.max(0, offset);
        spans.push({ category: 'financial', start, end: start + token.length });
      }
    }
  }

  for (const m of text.matchAll(STREET_ADDRESS_REGEX)) {
    if (m.index !== undefined) {
      spans.push({ category: 'address', start: m.index, end: m.index + m[0].length });
    }
  }

  for (const m of text.matchAll(PHONE_REGEX)) {
    if (m.index !== undefined) {
      const digitsOnly = m[0].replace(/\D/g, '');
      if (digitsOnly.length >= 7 && digitsOnly.length <= 15) {
        spans.push({ category: 'phone', start: m.index, end: m.index + m[0].length });
      }
    }
  }

  // Sort by start offset ascending, longest match first on ties, and drop overlaps
  spans.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
  const nonOverlapping: CandidateSpan[] = [];
  let cursor = 0;
  for (const span of spans) {
    if (span.start < cursor) continue;
    nonOverlapping.push(span);
    cursor = span.end;
  }

  return nonOverlapping;
}

/**
 * Runs entirely locally in memory to detect & optionally redact PII without
 * sending raw personal details to any cloud API.
 */
export function detectAndRedactPii(
  text: string,
  options: { redact?: boolean; simulateUnavailable?: boolean } = {},
): PiiScanResult {
  if (!isLocalPiiEngineAvailable(options.simulateUnavailable)) {
    throw new LocalPiiUnavailableError(
      'Local on-device personal information engine is unavailable. Cloud fallback is blocked by privacy policy.',
    );
  }

  const counts: Record<PiiCategory, number> = {
    phone: 0,
    email: 0,
    address: 0,
    personal_id: 0,
    financial: 0,
  };

  if (!text) {
    return {
      redactedText: text,
      matches: [],
      counts,
      totalMatches: 0,
      engineAvailable: true,
    };
  }

  const spans = collectMatches(text);
  const redact = options.redact ?? true;

  let out = '';
  let lastIndex = 0;
  const matches: PiiDetectionMatch[] = [];

  for (const span of spans) {
    const placeholder = PII_PLACEHOLDERS[span.category];
    counts[span.category] += 1;
    matches.push({
      category: span.category,
      placeholder,
      start: span.start,
      end: span.end,
    });
    if (redact) {
      out += text.slice(lastIndex, span.start) + placeholder;
      lastIndex = span.end;
    }
  }

  if (redact) {
    out += text.slice(lastIndex);
  }

  return {
    redactedText: redact ? out : text,
    matches,
    counts,
    totalMatches: spans.length,
    engineAvailable: true,
  };
}

export function redactSegmentsLocally<T extends { id: string; text: string }>(
  segments: T[],
  options: { redact?: boolean; simulateUnavailable?: boolean } = {},
): {
  segments: T[];
  counts: Record<PiiCategory, number>;
  totalMatches: number;
} {
  const counts: Record<PiiCategory, number> = {
    phone: 0,
    email: 0,
    address: 0,
    personal_id: 0,
    financial: 0,
  };
  let totalMatches = 0;

  const processed = segments.map((seg) => {
    const scan = detectAndRedactPii(seg.text, options);
    totalMatches += scan.totalMatches;
    (Object.keys(counts) as PiiCategory[]).forEach((k) => {
      counts[k] += scan.counts[k];
    });
    return {
      ...seg,
      text: scan.redactedText,
    };
  });

  return {
    segments: processed,
    counts,
    totalMatches,
  };
}
