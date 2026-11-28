/**
 * Brazilian WhatsApp phone helpers.
 *
 * Accepted inputs (examples): "(85) 99999-1234", "85 9999-1234",
 * "+55 85 99999-1234", "085999991234", "5585999991234".
 * Output: digits only with country code, e.g. "5585999991234".
 * Numbers with another country code are accepted when written with "+".
 */
export type PhoneResult = { ok: true; value: string | null } | { ok: false };

export function normalizeWhatsAppPhone(input: string | null | undefined): PhoneResult {
  const raw = (input ?? '').trim();
  if (raw === '') return { ok: true, value: null };

  const hasPlus = raw.startsWith('+');
  let digits = raw.replace(/\D/g, '');

  if (hasPlus && !digits.startsWith('55')) {
    return /^[1-9]\d{9,14}$/.test(digits) ? { ok: true, value: digits } : { ok: false };
  }

  digits = digits.replace(/^0+/, ''); // trunk prefix "0"
  if (digits.length >= 12 && digits.startsWith('55')) digits = digits.slice(2);

  // DDD (11–99) + 8 or 9 digits
  if (!/^[1-9][1-9]\d{8,9}$/.test(digits)) return { ok: false };
  if (digits.length === 11 && digits[2] !== '9') return { ok: false }; // 9-digit numbers are mobiles

  return { ok: true, value: `55${digits}` };
}

/** Pretty print for display: (85) 99999-1234 */
export function formatPhone(value: string | null | undefined): string {
  if (!value) return '';
  if (value.startsWith('55') && (value.length === 12 || value.length === 13)) {
    const ddd = value.slice(2, 4);
    const rest = value.slice(4);
    const split = rest.length === 9 ? 5 : 4;
    return `(${ddd}) ${rest.slice(0, split)}-${rest.slice(split)}`;
  }
  return `+${value}`;
}
