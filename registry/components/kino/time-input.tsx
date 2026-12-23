'use client'

import type { InputBoxSize } from '@/registry/components/kino/input'
import { useLocale } from '@/registry/lib/dates'
import { mergeRefs } from '@/registry/lib/refs'
import { SegmentedBody, segmentedBoxClassName } from '@/registry/lib/segmented-input'
import { useSegmentTyping } from '@/registry/lib/segmented-typing'
import {
  createTimeInputController,
  TimeInput as TimeInputPrimitive,
  TimeInputSegment,
} from '@ui-sdk/react/time-input'
import { type ComponentProps, useMemo, useState } from 'react'

import { cn } from '@/lib/utils'

/*
 * ui-sdk's Time input: a time typed a segment at a time, on the locale's
 * clock. It looks and moves as the Date input does: one highlight marks the
 * segment you are in and glides to the next, and each number rolls up or
 * down to its new value.
 */
function TimeInput({
  locale,
  className,
  size,
  controller: controllerProp,
  ref,
  ...props
}: Omit<ComponentProps<typeof TimeInputPrimitive>, 'className' | 'children'> & {
  className?: string
  size?: InputBoxSize
}) {
  const resolved = useLocale(locale)
  const [own] = useState(createTimeInputController)
  const controller = controllerProp ?? own
  const typing = useSegmentTyping(controller, resolved)
  const refs = useMemo(() => mergeRefs(ref, typing), [ref, typing])
  return (
    <TimeInputPrimitive
      ref={refs}
      controller={controller}
      locale={resolved}
      className={cn(segmentedBoxClassName(size), className)}
      // A group's disabled state, which ui-sdk shows only on its segments, so its label reads as inactive too.
      render={(own: ComponentProps<'div'>, state: { disabled: boolean }) => (
        <div {...own} aria-disabled={state.disabled || undefined} />
      )}
      {...props}
    >
      {(state) => (
        <SegmentedBody
          segments={state.segments}
          value={state.value}
          Segment={TimeInputSegment}
          locale={resolved}
        />
      )}
    </TimeInputPrimitive>
  )
}

export { TimeInput }
