/**
 * Whole counts for shares that don't come out whole, which add up to `total`:
 * each takes the whole part of its `exact` share, and what is left goes one
 * at a time to the biggest remainders, a tie to the bigger share and then to
 * the earlier. `exact` sums to `total`; a share at or below zero takes none.
 * The Waffle chart's squares and the Allocation's shares share it.
 */
export function largestRemainder(exact: readonly number[], total: number): number[] {
  const shares = exact.map((share) => (Number.isFinite(share) ? Math.max(0, share) : 0))
  const counts = shares.map(Math.floor)
  let left = total - counts.reduce((all, count) => all + count, 0)
  const byRemainder = shares
    .map((share, at) => ({ at, remainder: share - Math.floor(share), share }))
    .filter(({ share }) => share > 0)
    .sort((a, b) => b.remainder - a.remainder || b.share - a.share || a.at - b.at)
  for (const { at } of byRemainder) {
    if (left <= 0) break
    counts[at]! += 1
    left -= 1
  }
  return counts
}
