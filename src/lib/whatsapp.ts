/**
 * Normalize a Pakistani mobile number into an international digits-only string for `wa.me`,
 * or return null when no dialable number is present.
 */
export function normalizeWhatsAppNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = '92' + digits.slice(1);
  }
  return digits.length >= 10 ? digits : null;
}

export function buildWhatsAppUrl(phone: string | null | undefined, message: string): string | null {
  const num = normalizeWhatsAppNumber(phone);
  if (!num) return null;
  return `https://wa.me/${num}?text=${encodeURIComponent(message)}`;
}
