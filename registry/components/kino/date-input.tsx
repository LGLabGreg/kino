'use client'

import type { InputBoxSize } from '@/registry/components/kino/input'
import { useLocale } from '@/registry/lib/dates'
import { mergeRefs } from '@/registry/lib/refs'
import { SegmentedBody, segmentedBoxClassName } from '@/registry/lib/segmented-input'
import { useSegmentTyping } from '@/registry/lib/segmented-typing'
import {
  createDateInputController,
  DateInput as DateInputPrimitive,
  DateInputSegment,
} from '@ui-sdk/react/date-input'
import { type ComponentProps, useMemo, useState } from 'react'

import { cn } from '@/lib/utils'

/*
 * ui-sdk's Date input: a date typed a segment at a time, in the order the
 * locale writes it. One highlight marks the segment you are in and glides
 * to the next, and each number rolls up or down to its new value, however
 * it changed. Finer than a day, the time's segments follow the date's in
 * the same field.
 */
function DateInput({
  locale,
  className,
  size,
  controller: controllerProp,
  ref,
  ...props
}: Omit<ComponentProps<typeof DateInputPrimitive>, 'className' | 'children'> & {
  className?: string
  size?: InputBoxSize
}) {
  const resolved = useLocale(locale)
  const [own] = useState(createDateInputController)
  const controller = controllerProp ?? own
  const typing = useSegmentTyping(controller, resolved)
  const refs = useMemo(() => mergeRefs(ref, typing), [ref, typing])
  const time = props.granularity !== undefined && props.granularity !== 'day'
  return (
    <DateInputPrimitive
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
          Segment={DateInputSegment}
          locale={resolved}
          compact={time}
        />
      )}
    </DateInputPrimitive>
  )
}

export { DateInput }
