import { describe, it, expect } from 'vitest';
import { normalizeWhatsAppNumber, buildWhatsAppUrl } from '../whatsapp';

describe('whatsapp helpers', () => {
  it('normalizes Pakistani 03XX mobile numbers to 92 format', () => {
    expect(normalizeWhatsAppNumber('0300-1234567')).toBe('923001234567');
    expect(normalizeWhatsAppNumber('03001234567')).toBe('923001234567');
    expect(normalizeWhatsAppNumber('+92 300 1234567')).toBe('923001234567');
    expect(normalizeWhatsAppNumber('00923001234567')).toBe('923001234567');
  });

  it('returns null for empty or invalid numbers', () => {
    expect(normalizeWhatsAppNumber('')).toBeNull();
    expect(normalizeWhatsAppNumber('—')).toBeNull();
    expect(normalizeWhatsAppNumber('12345')).toBeNull();
  });

  it('builds encoded wa.me URL', () => {
    const url = buildWhatsAppUrl('0300-1234567', 'Fee Rs 2,000');
    expect(url).toBe('https://wa.me/923001234567?text=Fee%20Rs%202%2C000');
  });
});
