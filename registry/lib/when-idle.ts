/**
 * Runs `run` once the page is idle, or after `timeout` ms at the latest, and
 * gives a function that cancels it. Safari has no `requestIdleCallback`, so
 * there it runs a short wait after now.
 */
export function whenIdle(run: () => void, timeout = 2000): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(run, { timeout })
    return () => cancelIdleCallback(id)
  }
  const id = setTimeout(run, 200)
  return () => clearTimeout(id)
}
