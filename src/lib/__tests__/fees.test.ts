import { describe, it, expect } from 'vitest';
import { calculateStudentNetFee } from '../fees';

describe('calculateStudentNetFee', () => {
  it('returns full class fee when no discount is applied', () => {
    expect(calculateStudentNetFee(2500, null, null)).toBe(2500);
    expect(calculateStudentNetFee(2500, '', 0)).toBe(2500);
  });

  it('subtracts fixed amount discounts and clamps at 0', () => {
    expect(calculateStudentNetFee(2500, 'amount', 500)).toBe(2000);
    expect(calculateStudentNetFee(1800, 'amount', 1800)).toBe(0);
    expect(calculateStudentNetFee(0, 'amount', 500)).toBe(0);
  });

  it('applies rounded percentage discounts including 100% scholarships', () => {
    expect(calculateStudentNetFee(2500, 'percentage', 50)).toBe(1250);
    expect(calculateStudentNetFee(2500, 'percentage', 100)).toBe(0);
    expect(calculateStudentNetFee(1500, 'percentage', 33)).toBe(1005);
  });
});
