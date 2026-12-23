/**
 * Phone numbers are stored in E.164 form ("+33612345678") so the number typed
 * on the login page, the one entered by the admin and the one Telegram shares
 * ("33612345678", no plus sign) all compare equal.
 */

/** Returns the E.164 form, or null if the input cannot be a phone number. */
export function normalizePhone(input: string, defaultCountryCode = '33'): string | null {
  const raw = input.trim();
  if (!raw) return null;
  if (/[^\d\s().+\-/]/.test(raw)) return null;

  let digits = raw.replace(/[^\d+]/g, '');
  if (digits.indexOf('+') > 0 || (digits.match(/\+/g) ?? []).length > 1) return null;

  if (digits.startsWith('+')) {
    digits = digits.slice(1);
  } else if (digits.startsWith('00')) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0')) {
    // National format ("06 12 34 56 78"): drop the trunk 0, add the default country code.
    digits = defaultCountryCode + digits.slice(1);
  }
  // Otherwise the number already starts with its country code (as Telegram sends it).

  // "+33 (0)6 12…" — drop a trunk zero written after the French country code.
  if (digits.startsWith('330') && digits.length === 12) digits = '33' + digits.slice(3);

  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  return `+${digits}`;
}

/** "+33612345678" -> "+33 6 •• •• 56 78" (for screens and logs). */
export function maskPhone(phone: string): string {
  if (phone.length < 6) return phone;
  return `${phone.slice(0, 4)} •• •• ${phone.slice(-4, -2)} ${phone.slice(-2)}`;
}
