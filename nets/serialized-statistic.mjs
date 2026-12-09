/** JSON serializes signed zero as zero. Keep numeric publication guards aligned with that representation. */
export function canonicalStatistic(value) {
  return value === 0 ? 0 : value;
}
