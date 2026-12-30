import type { Resolution, Resolved } from '@/registry/lib/diff-math'
import { type ChangeDetails, createChange, definePrimitive } from '@ui-sdk/core'

/*
 * What a person decided about each change of a diff: the Diff's primitive.
 * Accept and Reject decide one change, Accept all and Reject all every
 * change still open. A decision reaches `onResolvedChange` with who made it
 * in `details.source` and the changes it decided in `details.ids`, so an app
 * can refuse one with `details.cancel()`. An agent decides through the same
 * actions.
 *
 * For a decision made outside the text, `current` is the change lit for it:
 * Next and Previous move it over the open changes and stop at the ends, and
 * once it is decided it moves on to the next open change, else back to the
 * one before, else to none. It is what a person sees, not what an agent
 * decides, so stepping is no agent's action. A press on a change marked
 * `data-diff-change` inside `content` lights it.
 */

/** Why changes were decided: a press on a change's own button or on Accept all or Reject all, or code and agents (`imperative`). */
type DiffReviewReason = 'accept-press' | 'reject-press' | 'all-press' | 'imperative'

/** What a decision reports, beside a change's usual details. */
type DiffReviewDetails = ChangeDetails<DiffReviewReason> & {
  /** The changes this decision decided. */
  ids: readonly string[]
  resolution: Resolution
}

/** Why the lit change moved: Next or Previous, a press on a change's words, a decision of the lit one, or code (`imperative`). */
type DiffCurrentReason = 'step-press' | 'change-press' | 'decided' | 'imperative'

type DiffReviewOptions = {
  resolved?: Resolved
  defaultResolved?: Resolved
  onResolvedChange?: (resolved: Resolved, details: DiffReviewDetails) => void
  /** Every change's id, in order: what Accept all and Reject all decide. */
  changes?: readonly string[]
  /** What a person and an agent hear each change called as the diff reads with `resolved`, by id, such as "change at line 8". */
  namesOf?: (resolved: Resolved) => ReadonlyMap<string, string>
  /** The changes after may still rewrite while it arrives, which wait to be decided. */
  growing?: readonly string[]
  /** Whether after has all arrived. Until then Accept all and Reject all wait, since more changes may come. */
  complete?: boolean
  /** Shows the changes with nothing to decide. */
  readOnly?: boolean
  /** Decides every change at once, as one rewrite: `accept` and `reject` refuse a change alone. */
  whole?: boolean
  /** The change lit for a decision made outside the text. */
  current?: string | null
  defaultCurrent?: string | null
  onCurrentChange?: (
    current: string | null,
    details: ChangeDetails<DiffCurrentReason>,
  ) => void
}

/** What the root renders from. */
type DiffReviewRootState = {
  resolved: Resolved
  readOnly: boolean
  current: string | null
}

const NONE: Resolved = {}
const NO_IDS: readonly string[] = []

const diffReview = definePrimitive({
  name: 'diff',
  options: {
    resolved: 'value',
    defaultResolved: 'value',
    onResolvedChange: 'callback',
    changes: 'list',
    namesOf: 'callback',
    growing: 'list',
    complete: 'boolean',
    readOnly: 'boolean',
    whole: 'boolean',
    current: 'value',
    defaultCurrent: 'value',
    onCurrentChange: 'callback',
  },
  controlled: ['resolved', 'current'],
  state: (options: DiffReviewOptions) => ({
    resolved: options.resolved ?? options.defaultResolved ?? NONE,
    current: options.current ?? options.defaultCurrent ?? null,
    changes: options.changes ?? NO_IDS,
    growing: options.growing ?? NO_IDS,
    complete: options.complete ?? true,
    readOnly: !!options.readOnly,
    whole: !!options.whole,
  }),
  sync: (options) => ({
    ...(options.resolved === undefined ? {} : { resolved: options.resolved }),
    ...(options.current === undefined ? {} : { current: options.current }),
    changes: options.changes ?? NO_IDS,
    growing: options.growing ?? NO_IDS,
    complete: options.complete ?? true,
    readOnly: !!options.readOnly,
    whole: !!options.whole,
  }),
  api: (context) => {
    const { store } = context
    const change = createChange(context)
    /** Whether change `id` can be decided now: it is one of the diff's, and after won't rewrite it. */
    const decidable = (id: string) => {
      const { changes, growing, readOnly } = store.get()
      return !readOnly && !growing.includes(id) && changes.includes(id)
    }
    const decide = (
      ids: readonly string[],
      resolution: Resolution,
      reason: DiffReviewReason,
      event?: Event,
    ) => {
      const { resolved } = store.get()
      const able = ids.filter(decidable)
      if (able.length === 0) return false
      const open = able.filter((id) => resolved[id] !== resolution)
      // Text, not `false`, when there is nothing to do: an agent's step then passes and says so.
      if (open.length === 0) return `Already ${resolution}.`
      const next = { ...resolved }
      for (const id of open) next[id] = resolution
      const { current, changes } = store.get()
      if (!change('resolved', next, { reason, event, ids: open, resolution }))
        return false
      // The lit change, once decided, hands on to the next one still open, else the one before.
      if (current !== null && open.includes(current)) {
        const at = changes.indexOf(current)
        const left = changes.filter((id) => next[id] === undefined)
        const moved =
          left.find((id) => changes.indexOf(id) > at) ??
          left.filter((id) => changes.indexOf(id) < at).at(-1) ??
          null
        change('current', moved, { reason: 'decided', event })
      }
      return true
    }
    /** The changes not decided yet, by id. */
    const open = () => {
      const { changes, resolved } = store.get()
      return changes.filter((id) => resolved[id] === undefined)
    }
    /** Lights open change `id`. */
    const light = (id: string | null, reason: DiffCurrentReason, event?: Event) =>
      id !== null &&
      id !== store.get().current &&
      open().includes(id) &&
      change('current', id, { reason, event })
    /** The open change `by` one step from the lit one, or from either end when none is lit; null past the ends. */
    const step = (by: 1 | -1) => {
      const { changes, current } = store.get()
      const at =
        current === null ? (by === 1 ? -1 : changes.length) : changes.indexOf(current)
      const left = open()
      return (
        (by === 1
          ? left.find((id) => changes.indexOf(id) > at)
          : left.filter((id) => changes.indexOf(id) < at).at(-1)) ?? null
      )
    }
    /** Whether Accept all and Reject all can decide now: after has all arrived and a change is open. */
    const canDecideAll = () => {
      const { complete, readOnly } = store.get()
      return complete && !readOnly && open().length > 0
    }
    const all = (resolution: Resolution, event?: Event) => {
      const { complete, readOnly } = store.get()
      if (complete && !readOnly && open().length === 0)
        return 'Every change is already decided.'
      return (
        canDecideAll() &&
        decide(open(), resolution, event ? 'all-press' : 'imperative', event)
      )
    }
    /** The changes an agent can decide alone now, by id and name: one after may still rewrite is left out until it can't, and none when they are decided as one. */
    const items = () => {
      const { changes, resolved, whole } = store.get()
      if (whole) return []
      const names = context.options().namesOf?.(resolved)
      return changes
        .filter(decidable)
        .map((id) => ({ value: id, label: names?.get(id) ?? id }))
    }
    return {
      open,
      items,
      decidable,
      canDecideAll,
      /** Takes change `id`'s after. */
      accept: (id: string, event?: Event) =>
        !store.get().whole &&
        decide([id], 'accepted', event ? 'accept-press' : 'imperative', event),
      /** Keeps change `id`'s before. */
      reject: (id: string, event?: Event) =>
        !store.get().whole &&
        decide([id], 'rejected', event ? 'reject-press' : 'imperative', event),
      /** Takes every open change's after, once after has all arrived. */
      acceptAll: (event?: Event) => all('accepted', event),
      /** Keeps every open change's before, once after has all arrived. */
      rejectAll: (event?: Event) => all('rejected', event),
      /** Lights the next open change; false at the last. */
      next: (event?: Event) => light(step(1), event ? 'step-press' : 'imperative', event),
      /** Lights the open change before the lit one; false at the first. */
      previous: (event?: Event) =>
        light(step(-1), event ? 'step-press' : 'imperative', event),
      /** Lights open change `id`, such as on a press on its words. */
      show: (id: string, event?: Event) =>
        light(id, event ? 'change-press' : 'imperative', event),
    }
  },
  slots: (slot) => ({
    root: slot<Record<never, never>, DiffReviewRootState>({
      state: (state) => ({
        resolved: state.resolved,
        readOnly: state.readOnly,
        current: state.current,
      }),
      attrs: (state) => ({
        role: 'group',
        'data-read-only': state.readOnly ? '' : undefined,
      }),
    }),
    // What holds the changes: a press on an open change marked `data-diff-change`, where a bar of the caller's decides, lights it.
    content: slot({
      on: {
        click: (event, { api }) => {
          const target = event.target instanceof Element ? event.target : null
          const id = target
            ?.closest('[data-diff-change]')
            ?.getAttribute('data-diff-change')
          if (id) api.show(id, event)
        },
      },
    }),
  }),
  agent: {
    actions: ['accept', 'reject', 'acceptAll', 'rejectAll'],
    // The changes `accept` and `reject` take, by name, so an agent never guesses an id.
    items: (api) => api.items(),
    closed: true,
  },
})

export { diffReview }
export type {
  DiffCurrentReason,
  DiffReviewDetails,
  DiffReviewOptions,
  DiffReviewReason,
  DiffReviewRootState,
}
