export type ParsedContactInput = {
  contacts: string[];
  duplicates: string[];
  invalidCount: number;
  total: number;
};

export type ContactSummary = {
  total: number;
  unique: number;
  duplicated: number;
  invalid: number;
};

const MIN_PHONE_DIGITS = 8;
const MAX_PHONE_DIGITS = 15;

export function splitContactTokens(input: string): string[] {
  return String(input || '')
    .split(/[\n\t,;]+/)
    .map(token => token.trim())
    .filter(token => token !== '');
}

export function normalizeContactNumber(raw: string, prefix = 0): string | null {
  const value = String(raw ?? '').trim();
  if (!value) return null;

  const digitsOnly = value.replace(/\D/g, '');
  if (!digitsOnly) return null;

  const hasInternationalPrefix = /^[^\d]*\+/.test(value) || /^[^\d]*00/.test(value);
  let digits = hasInternationalPrefix ? digitsOnly.replace(/^00/, '') : digitsOnly;

  if (!hasInternationalPrefix) {
    digits = digits.replace(/^0+/, '');
    const countryPrefix = Number.isFinite(prefix) && prefix > 0 ? String(Math.trunc(prefix)) : '';
    if (countryPrefix && digits) {
      const remainingDigits = digits.length - countryPrefix.length;
      const minimumRemaining = countryPrefix === '55' ? 10 : 9;
      const alreadyPrefixed = digits.startsWith(countryPrefix) && remainingDigits >= minimumRemaining;
      if (!alreadyPrefixed) digits = `${countryPrefix}${digits}`;
    }
  }

  if (digits.startsWith('0')) return null;
  if (digits.length < MIN_PHONE_DIGITS || digits.length > MAX_PHONE_DIGITS) return null;

  return digits;
}

export function parseContactInput(input: string, prefix = 0): ParsedContactInput {
  const tokens = splitContactTokens(input);
  const seen = new Set<string>();
  const contacts: string[] = [];
  const duplicates: string[] = [];
  let invalidCount = 0;

  for (const token of tokens) {
    const normalized = normalizeContactNumber(token, prefix);
    if (!normalized) {
      invalidCount += 1;
      continue;
    }
    if (seen.has(normalized)) {
      duplicates.push(normalized);
      continue;
    }
    seen.add(normalized);
    contacts.push(normalized);
  }

  return {
    contacts,
    duplicates,
    invalidCount,
    total: tokens.length
  };
}

export function summarizeContactInput(input: string, prefix = 0): ContactSummary {
  const parsed = parseContactInput(input, prefix);
  return {
    total: parsed.total,
    unique: parsed.contacts.length,
    duplicated: parsed.duplicates.length,
    invalid: parsed.invalidCount
  };
}

export function createContactSummaryMemo() {
  let lastInput: string | undefined;
  let lastPrefix: number | undefined;
  let lastSummary: ContactSummary | undefined;

  return (input: string, prefix = 0): ContactSummary => {
    if (lastSummary && input === lastInput && prefix === lastPrefix) return lastSummary;
    lastInput = input;
    lastPrefix = prefix;
    lastSummary = summarizeContactInput(input, prefix);
    return lastSummary;
  };
}
