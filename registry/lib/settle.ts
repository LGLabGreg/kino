import { useMemo, useRef, useState } from 'react'

/**
 * Runs `action` and calls `finish` with whether it worked, at once or when its
 * promise settles, and whether it had to wait for one: an action that answers
 * at once has nothing to show while it runs. A throw is a failure, and its
 * reason goes to `finish` too; a success passes on what the action gave back.
 * The Confirm button's action, the Inline edit's save, the Form's submit, the
 * Sign in block's requests and the Sign up block's resend share it.
 */
export function settle<Value>(
  action: (() => Value | Promise<Value>) | undefined,
  finish: (ok: boolean, waited: boolean, reason?: unknown, value?: Value) => void,
) {
  let result: Value | Promise<Value> | undefined
  try {
    result = action?.()
  } catch (error) {
    finish(false, false, error)
    return
  }
  if (result instanceof Promise) {
    result.then(
      (value) => finish(true, true, undefined, value),
      (error: unknown) => finish(false, true, error),
    )
  } else finish(true, false, undefined, result)
}

/**
 * Requests of which only the latest counts: `request` runs an action and
 * resolves with whether it worked and what it gave back, or with null once
 * a later request or `drop` has replaced it, such as when the person has
 * moved on. The Sign in blocks' flows share it.
 */
export function useLatestRequest() {
  const run = useRef(0)
  return useMemo(
    () => ({
      request: <Value>(action: () => Value | Promise<Value>) => {
        run.current += 1
        const mine = run.current
        return new Promise<{ ok: boolean; value?: Value } | null>((resolve) => {
          settle(action, (ok, _waited, _reason, value) =>
            resolve(run.current === mine ? { ok, value } : null),
          )
        })
      },
      /**
       * Runs `action` as `request` does, and calls `finish` with how it went
       * only while it is still the latest: at once when it answers at once,
       * with `waited` false, so there is nothing to show while it runs.
       */
      run: <Value>(
        action: () => Value | Promise<Value>,
        finish: (result: { ok: boolean; waited: boolean; value?: Value }) => void,
      ) => {
        run.current += 1
        const mine = run.current
        settle(action, (ok, waited, _reason, value) => {
          if (run.current === mine) finish({ ok, waited, value })
        })
      },
      /** Drops whatever is running: its answer is never used. */
      drop: () => {
        run.current += 1
      },
    }),
    [],
  )
}

/**
 * What a pick shows, such as a period's data: `first` shows `firstValue`, the
 * caller's on every render, so a new value from them shows, and any other pick
 * is read through `load`. An answer given at once shows at once; a promise
 * shows `loading` until it settles, the latest pick's answer alone counting,
 * and a failure keeps what showed, with `error`. The Revenue dashboard's
 * periods share it.
 */
export function usePickRead<Pick extends string, Value>(
  first: Pick,
  firstValue: Value,
  load: (pick: Pick) => Value | Promise<Value>,
) {
  const latest = useLatestRequest()
  const [read, setRead] = useState<{
    pick: Pick
    /** What `load` gave for a pick other than `first`, or null to show `firstValue`. */
    answer: { value: Value } | null
    status: 'ready' | 'loading' | 'error'
  }>({ pick: first, answer: null, status: 'ready' })

  function show(pick: Pick) {
    if (pick === first) {
      latest.drop()
      setRead({ pick, answer: null, status: 'ready' })
      return
    }
    let settled = false
    latest.run(
      () => load(pick),
      ({ ok, value }) => {
        settled = true
        setRead((was) =>
          ok
            ? { pick, answer: { value: value as Value }, status: 'ready' }
            : { ...was, pick, status: 'error' },
        )
      },
    )
    if (!settled) setRead((was) => ({ ...was, pick, status: 'loading' }))
  }

  return {
    pick: read.pick,
    value: read.answer ? read.answer.value : firstValue,
    status: read.status,
    show,
    retry: () => show(read.pick),
  }
}
