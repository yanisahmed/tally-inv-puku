/**
 * Phone number normalisation for outbound messaging.
 *
 * Contacts are entered by hand, so a number may arrive as `01712345678`,
 * `017-1234-5678` or `+8801712345678`. Messaging providers need a single
 * international form, so every number is reduced to `+` followed by digits.
 */

/** The country code used when a number is given in local form. */
export const DEFAULT_COUNTRY_CODE = '880';

/**
 * Reduce a phone number to international form.
 *
 * Returns null when the number cannot be understood, so a message is skipped
 * rather than sent to a wrong number.
 */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null;

  // Keep only digits and a leading plus, so spaces, dashes, brackets and
  // stray characters do not change the number.
  const trimmed = input.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');

  if (digits.length === 0) return null;

  // A number already given in international form.
  if (hasPlus) {
    return digits.length >= 8 ? `+${digits}` : null;
  }

  // A local number, for example 01712345678.
  if (digits.startsWith('0')) {
    const national = digits.slice(1);

    if (national.length < 8) return null;

    return `+${DEFAULT_COUNTRY_CODE}${national}`;
  }

  // A number without a leading zero, for example 1712345678.
  if (digits.length >= 8) {
    return `+${DEFAULT_COUNTRY_CODE}${digits}`;
  }

  return null;
}

/** True when a number can be turned into an international form. */
export function isDeliverablePhone(input: string | null | undefined): boolean {
  return normalizePhone(input) !== null;
}
