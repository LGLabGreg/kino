/** The chart colour for a series or a share in place `slot`, from 0, in a cycle of five. */
export function chartColor(slot: number): string {
  return `var(--chart-${(slot % 5) + 1})`
}
