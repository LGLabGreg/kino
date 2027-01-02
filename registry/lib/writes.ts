'use client'

import {
  startTransition,
  useCallback,
  useDeferredValue,
  useLayoutEffect,
  useMemo,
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

  // Follows the number, not the object: React makes the object anew each time it renders while another update waits, and the two would update each other without end.
  const answeredTurn = answered.turn
  // eslint-disable-next-line react-hooks/set-state-in-effect -- only an update made once the answer shows is an urgent one after it
  useLayoutEffect(() => setLatest(answeredTurn), [answeredTurn])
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

/** A change on its way: the whole value it makes, or what it does to the saved one. */
interface Change<Value> {
  turn: number
  next: Value | ((saved: Value) => Value)
  /** Saved, and kept while an earlier change is on its way, so that one never shows over it. */
  landed?: boolean
}

const replay = <Value>(saved: Value, changes: readonly Change<Value>[]): Value =>
  changes.reduce(
    (value, { next }) =>
      typeof next === 'function' ? (next as (saved: Value) => Value)(value) : next,
    saved,
  )

/** Without the changes that are saved and have no earlier one still on its way. */
const unsettled = <Value>(changes: readonly Change<Value>[]) => {
  const first = changes.findIndex((each) => !each.landed)
  return first === -1 ? [] : changes.slice(first)
}

const landing = <Value>(changes: readonly Change<Value>[], turn: number) =>
  changes.map((each) => (each.turn === turn ? { ...each, landed: true } : each))

/**
 * What a control that applies as it changes shows, and how it changes it:
 * `apply(next, write)` shows `next` at once and runs `write`, then shows
 * `saved` again, which the write has changed by then. It rejects when the
 * write does, once `saved` shows again.
 *
 * `next` is the whole value, so a later change carries an earlier one. An
 * earlier write that is refused doesn't reject then: the later one says how it went.
 *
 * Where each write saves only its own change, such as one card's move, `next`
 * is a function of the saved value. It is drawn over whatever is saved by
 * then, other people's changes included, and a refusal always rejects. It has
 * to leave a value that already holds the change as it is.
 */
export function useApplied<Value>(saved: Value) {
  const [changes, setChanges] = useState<readonly Change<Value>[]>([])
  const turns = useRef(0)
  // The whole values on their way or saved, without those a later save replaced.
  const kept = useRef<readonly number[]>([])
  const write = useWrite()

  const apply = useCallback(
    async (next: Change<Value>['next'], run: () => unknown): Promise<void> => {
      const turn = ++turns.current
      const whole = typeof next !== 'function'
      if (whole) kept.current = [...kept.current, turn]
      setChanges((all) => [...all, { turn, next }])
      try {
        await write(run)
        if (whole) kept.current = kept.current.filter((each) => each >= turn)
        setChanges((all) =>
          unsettled(whole ? all.filter((each) => each.turn > turn) : landing(all, turn)),
        )
      } catch (error) {
        kept.current = kept.current.filter((each) => each !== turn)
        flushSync(() =>
          setChanges((all) => unsettled(all.filter((each) => each.turn !== turn))),
        )
        if (!whole || !kept.current.some((each) => each > turn)) throw error
      }
    },
    [write],
  )
  const shown = useMemo(() => replay(saved, changes), [saved, changes])
  return [shown, apply] as const
}

/**
 * `useApplied` for a value a page may leave to the block: with no `given`, the
 * block starts from `initial` and keeps each change once its write is done.
 * They are kept in the order they were made, whichever write ends first.
 */
export function useOwnApplied<Value>(given: Value | undefined, initial: Value) {
  const [own, setOwn] = useState(initial)
  const [shown, applyTo] = useApplied(given === undefined ? own : given)
  const turns = useRef(0)
  const changes = useRef<readonly Change<Value>[]>([])

  const apply = useCallback(
    (next: Change<Value>['next'], run: () => unknown): Promise<void> => {
      const turn = ++turns.current
      changes.current = [...changes.current, { turn, next }]
      const keep = () => {
        const all = landing(changes.current, turn)
        const saved = all.filter((each) => each.landed && each.turn >= turn)
        changes.current = unsettled(all)
        setOwn((value) => replay(value, saved))
      }
      const drop = (error: unknown) => {
        changes.current = unsettled(changes.current.filter((each) => each.turn !== turn))
        throw error
      }
      return applyTo(next, () => {
        try {
          const saving = run()
          return saving instanceof Promise ? saving.then(keep, drop) : keep()
        } catch (error) {
          return drop(error)
        }
      })
    },
    [applyTo],
  )
  return [shown, apply] as const
}
