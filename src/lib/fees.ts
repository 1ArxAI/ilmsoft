/**
 * Mirrors PostgreSQL `public.student_net_fee(p_class_fee, p_discount_type, p_discount_value)`.
 * Net monthly fee = max(0, class fee − discount).
 */
export function calculateStudentNetFee(
  classFee: number | null | undefined,
  discountType: string | null | undefined,
  discountValue: number | null | undefined,
): number {
  const fee = Number(classFee) || 0;
  const val = Number(discountValue) || 0;
  let discount = 0;
  if (discountType === 'percentage') {
    discount = Math.round((fee * val) / 100);
  } else if (discountType === 'amount') {
    discount = val;
  }
  return Math.max(0, fee - discount);
}
