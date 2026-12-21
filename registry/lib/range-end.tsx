'use client'

import { FieldLabel } from '@/registry/components/kino/field'
import { useState, type ReactNode } from 'react'

/** What a Number input or a Money input says about a change: why it happened. */
interface RangeEndDetails {
  reason: string
}

/**
 * One end of a range, typed in a Number input or a Money input, for its
 * `value`, `onValueChange` and `onValueCommit`. What is typed stays a draft
 * until it is entered, with Enter or as focus leaves; a step, a scrub or an
 * agent's change applies at once. `apply` returns the end the range took,
 * which the field then shows, such as a value clamped at the other end; so
 * does a change of `amount` from elsewhere, such as a thumb.
 */
function useRangeEnd<Change extends RangeEndDetails, Commit extends RangeEndDetails>(
  amount: number | null,
  apply: (next: number | null, details: Change | Commit) => number | null,
  done?: () => void,
) {
  const [draft, setDraft] = useState(amount)
  const [applied, setApplied] = useState(amount)
  if (applied !== amount) {
    setApplied(amount)
    setDraft(amount)
  }
  return {
    value: draft,
    onValueChange: (next: number | null, details: Change) => {
      if (details.reason === 'input-change') return setDraft(next)
      setDraft(apply(next, details))
      // A call, such as an agent's, commits nothing after it: it is done now.
      if (details.reason === 'imperative') done?.()
    },
    onValueCommit: (next: number | null, details: Commit) => {
      // A typed number commits with its last change's reason; a step was applied as it changed.
      if (details.reason === 'input-commit' || details.reason === 'input-change')
        setDraft(apply(next, details))
      done?.()
    },
  }
}

/** A range end's small label, with the full name a screen reader and an agent use, such as "Minimum price" under "Minimum". */
function RangeEndLabel({ label, name }: { label: ReactNode; name: string }) {
  return (
    <FieldLabel size='sm'>
      <span aria-hidden>{label}</span>
      <span className='sr-only'>{name}</span>
    </FieldLabel>
  )
}

export { RangeEndLabel, useRangeEnd }
