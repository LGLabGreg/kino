'use client'

import {
  startTransition,
  useCallback,
  useDeferredValue,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { flushSync } from 'react-dom'

type Write = ((...args: never[]) => unknown) | undefined

/**
 * Runs a write a block was handed, and resolves once the page shows what it
 * changed, not when the server answers: a framework that reads the page again
 * after a write shows it some time later. So whatever waits on the write (a
 * Form, a confirm, a pressed button) stays busy until then, and what the block
 * does next, such as closing its dialog, comes with the new page. A rejection
 * comes at once, and a write that returns no promise runs as it is.
 *
 * The page's new read has to start as the write is called, as a Next.js server
 * action's does, or end before the write's promise does, as a loader's that the
 * write awaits. One started after the answer and not awaited isn't waited for.
 *
 * The write itself is never awaited in a transition: React would hold every
 * other transition until it ended, so no link would open while it ran.
 */
export function useWrite() {
  const [answered, setAnswered] = useState({ turn: 0 })
  const [latest, setLatest] = useState(0)
  // React may show the answer's transition ahead of an earlier one. A value deferred from an urgent update shows after both.
  const shown = useDeferredValue(latest)
  const turns = useRef(0)
  const waiting = useRef(new Map<number, () => void>())
  const mounted = useRef(false)

  // eslint-disable-next-line react-hooks/set-state-in-effect -- only an update made once the answer shows is an urgent one after it
  useLayoutEffect(() => setLatest(answered.turn), [answered])
  useLayoutEffect(() => {
    for (const [turn, done] of waiting.current) {
      if (turn > shown) continue
      waiting.current.delete(turn)
      done()
    }
  }, [shown])
  // A block that goes with what it deleted, or as the page moves on, shows nothing more to wait for.
  useLayoutEffect(() => {
    const held = waiting.current
    mounted.current = true
    return () => {
      mounted.current = false
      for (const done of held.values()) done()
      held.clear()
    }
  }, [])

  return useCallback(<Value>(write: () => Value): Value => {
    const result: unknown = write()
    if (!(result instanceof Promise)) return result as Value
    // React shows one state's transitions together. This one shows with any the write has just started, so the answer's below waits for that page too.
    startTransition(() => setAnswered((last) => ({ ...last })))
    return result.then(
      (value: unknown) =>
        new Promise((resolve) => {
          if (!mounted.current) return resolve(value)
          const turn = ++turns.current
          waiting.current.set(turn, () => resolve(value))
          startTransition(() => setAnswered({ turn }))
        }),
    ) as Value
  }, [])
}

/**
 * The writes a block takes as props, each run through `useWrite`: one line at
 * the top of the block, with every prop that changes what the page shows. A
 * question, whose answer comes back to the block alone, stays out.
 */
export function useWrites<Writes extends { [Name in keyof Writes]: Write }>(
  writes: Writes,
): Writes {
  const write = useWrite()
  return Object.fromEntries(
    Object.entries<Write>(writes).map(([name, run]) => [
      name,
      run && ((...args: never[]) => write(() => run(...args))),
    ]),
  ) as Writes
}

/**
 * What a control that applies as it changes shows, and how it changes it:
 * `apply(next, write)` shows `next` at once and runs `write`, then shows
 * `saved` again, which the write has changed by then. It rejects when the
 * write does, once `saved` shows again.
 *
 * `next` is the whole value, so a later change carries an earlier one. An
 * earlier write that is refused doesn't reject then: the later one says how it went.
 */
export function useApplied<Value>(saved: Value) {
  const [changes, setChanges] = useState<readonly { turn: number; value: Value }[]>([])
  const turns = useRef(0)
  // The changes on their way or saved, without those a later save replaced.
  const kept = useRef<readonly number[]>([])
  const write = useWrite()

  const apply = useCallback(
    async (next: Value, run: () => unknown): Promise<void> => {
      const turn = ++turns.current
      kept.current = [...kept.current, turn]
      setChanges((all) => [...all, { turn, value: next }])
      try {
        await write(run)
        kept.current = kept.current.filter((each) => each >= turn)
        setChanges((all) => all.filter((each) => each.turn > turn))
      } catch (error) {
        kept.current = kept.current.filter((each) => each !== turn)
        flushSync(() => setChanges((all) => all.filter((each) => each.turn !== turn)))
        if (!kept.current.some((each) => each > turn)) throw error
      }
    },
    [write],
  )
  const last = changes[changes.length - 1]
  return [last ? last.value : saved, apply] as const
}
