/** Where a key stands in a queue: waiting its turn, running, or neither, such as done. */
type QueueState = 'waiting' | 'running' | undefined

/** The keys that start now: the first that wait, up to `concurrency` running at once. */
function startable<K>(
  keys: readonly K[],
  stateOf: (key: K) => QueueState,
  concurrency: number,
): K[] {
  const running = keys.filter((key) => stateOf(key) === 'running').length
  const room = Math.max(0, concurrency - running)
  return keys.filter((key) => stateOf(key) === 'waiting').slice(0, room)
}

export { startable }

export type { QueueState }
