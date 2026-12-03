/*
 * Which item takes the place of one that leaves a list, such as where focus
 * goes once a row is deleted: the nearest after it that is still there, or
 * failing that, the nearest before it.
 */

/** The nearest key to `key` in `order` that `present` keeps: after it first, then before it. Null when none is, or `key` isn't in `order`. */
function nearestOf(
  order: readonly string[],
  key: string,
  present: (key: string) => boolean = () => true,
): string | null {
  const at = order.indexOf(key)
  if (at === -1) return null
  for (let index = at + 1; index < order.length; index += 1)
    if (present(order[index]!)) return order[index]!
  for (let index = at - 1; index >= 0; index -= 1)
    if (present(order[index]!)) return order[index]!
  return null
}

export { nearestOf }
