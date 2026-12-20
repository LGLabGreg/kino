import type { CodeDiff, Resolution, Resolved } from '@/registry/lib/diff-math'
import {
  type DiffReviewDetails,
  type DiffReviewOptions,
  diffReview,
} from '@/registry/lib/diff-review'
import { numberFormatter } from '@/registry/lib/number-format'
import { mergeRefs } from '@/registry/lib/refs'
import { type PartProps, usePrimitive } from '@ui-sdk/react/primitive'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'

/*
 * A diff's review as a view holds it: the Diff review primitive, and focus
 * that moves on to the same button of the next change still open, or to the
 * review's group once none follows. The Code diff, the Text diff and each
 * file of the Diff view's files hold one each. Each says its own decisions,
 * through `onResolvedChange`, in `decisionWords`, so a view that decides
 * several reviews at once says them as one.
 */

const integer = numberFormatter(undefined, { maximumFractionDigits: 0 })

// The group a review sits in takes focus once nothing is left to decide, with the controls' ring.
const reviewFocusClassName =
  'focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring/50 forced-colors:focus-visible:outline-2'

function useReview(
  props: Pick<
    DiffReviewOptions,
    | 'resolved'
    | 'defaultResolved'
    | 'onResolvedChange'
    | 'complete'
    | 'whole'
    | 'current'
    | 'defaultCurrent'
    | 'onCurrentChange'
  >,
  ids: readonly string[],
  growing: readonly string[],
  /** What each change is called as the diff reads with `resolved`, such as "change at line 8". */
  namesOf: (resolved: Resolved) => ReadonlyMap<string, string>,
  /** The buyer's ref on the root, beside the review's own. */
  forwarded: PartProps<'div'>['ref'],
) {
  // The root as state, so the buyer's ref and the review's own merge without reading a ref in render.
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  const ownRef = useMemo(() => mergeRefs(forwarded, setRoot), [forwarded])
  const moveFocus = useRef<{
    after: string
    kind: Resolution
    /** The control the decision was made from. */
    from: Element
  } | null>(null)
  const review = usePrimitive(diffReview, {
    resolved: props.resolved,
    defaultResolved: props.defaultResolved,
    onResolvedChange: (resolved: Resolved, details: DiffReviewDetails) => {
      props.onResolvedChange?.(resolved, details)
      if (details.canceled) return
      const last = details.ids.at(-1)
      const from = document.activeElement
      if (last !== undefined && from && root?.contains(from)) {
        moveFocus.current = { after: last, kind: details.resolution, from }
      }
    },
    changes: ids,
    namesOf,
    growing,
    complete: props.complete ?? true,
    readOnly: !props.onResolvedChange,
    whole: props.whole,
    current: props.current,
    defaultCurrent: props.defaultCurrent,
    onCurrentChange: props.onCurrentChange,
  })

  // Once the decision has rendered, focus left without its control moves on, never back to a change already passed; a control that stays, such as a bar's Accept, keeps it.
  useLayoutEffect(() => {
    const move = moveFocus.current
    if (move === null || !root) return
    moveFocus.current = null
    if (move.from.isConnected) return
    const from = ids.indexOf(move.after)
    const attribute = move.kind === 'accepted' ? 'data-diff-accept' : 'data-diff-reject'
    const target = review.api
      .open()
      .filter((id) => ids.indexOf(id) > from)
      .map((id) =>
        root.querySelector<HTMLButtonElement>(`[${attribute}="${CSS.escape(id)}"]`),
      )
      .find((button) => button && !button.disabled)
    ;(target ?? root).focus({ preventScroll: target === undefined })
  })

  return { review, root, rootRef: ownRef }
}

/** How a decision is said: the change by its name when it decides one, else how many it decides, or the rewrite when the changes are decided as one. */
function decisionWords(
  details: Pick<DiffReviewDetails, 'ids' | 'resolution'>,
  names: ReadonlyMap<string, string>,
  whole = false,
) {
  const word = details.resolution === 'accepted' ? 'Accepted' : 'Rejected'
  if (whole) return `${word} the rewrite`
  const [only] = details.ids
  if (details.ids.length === 1 && only !== undefined)
    return `${word} ${names.get(only) ?? 'change'}`
  return `${word} ${integer.format(details.ids.length)} changes`
}

/** The lines a Code diff's open changes add and remove: what its header counts. */
function openLines(diff: CodeDiff, resolved: Resolved) {
  let added = 0
  let removed = 0
  for (const change of diff.changes) {
    if (resolved[change.id] !== undefined) continue
    added += change.added.length
    removed += change.removed.length
  }
  return { added, removed }
}

export { decisionWords, openLines, reviewFocusClassName, useReview }
