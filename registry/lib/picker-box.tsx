'use client'

import {
  InputInvalidIcon,
  inputBoxVariants,
  type InputBoxSize,
} from '@/registry/components/kino/input'
import {
  InputGroupButton,
  inputGroupPresence,
} from '@/registry/components/kino/input-group'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import type { ComponentProps, ReactNode } from 'react'

import { cn } from '@/lib/utils'

/*
 * The field box a picker's value is typed into, as the Date picker and the
 * Date and time range picker draw it: the box, and at its end the invalid
 * mark, a Clear button and the button that opens the calendar. The pickers'
 * own parts hand these their behaviour.
 */

/** The box: a field of `size`, where a press outside the text goes to the text. */
function pickerBoxClassName(size?: InputBoxSize) {
  return cn(inputBoxVariants({ size }), 'cursor-text')
}

/** The box's end: the invalid mark, then `children` (a Clear button), then the calendar button. */
function PickerBoxEnd({
  children,
  trigger,
  ...props
}: Omit<ComponentProps<'span'>, 'className'> & { trigger: ReactNode }) {
  return (
    <span {...props} className='ms-auto flex shrink-0 items-center gap-0.5 pe-1.5'>
      <InputInvalidIcon className='pe-1' />
      {children}
      {trigger}
    </span>
  )
}

/** The calendar button: an icon button in the box, which its picker names and opens. */
function PickerTrigger({
  className,
  ...props
}: Omit<ComponentProps<typeof InputGroupButton>, 'size' | 'children'>) {
  return (
    <InputGroupButton
      {...props}
      size='icon-xs'
      className={cn('text-muted-foreground', className)}
    >
      <PickerIcon />
    </InputGroupButton>
  )
}

/** The calendar icon, on the calendar button and on a picker's own trigger. */
function PickerIcon() {
  return (
    <IconPlaceholder
      lucide='CalendarIcon'
      tabler='IconCalendar'
      hugeicons='Calendar01Icon'
      phosphor='CalendarIcon'
      remixicon='RiCalendarLine'
      aria-hidden
    />
  )
}

/** The Clear button, which fades in while `shown`: while there is something to clear. */
function PickerClear({
  shown,
  className,
  ...props
}: Omit<ComponentProps<typeof InputGroupButton>, 'size' | 'children'> & {
  shown: boolean
}) {
  return (
    <span data-shown={shown ? '' : undefined} className={cn(inputGroupPresence, 'flex')}>
      <InputGroupButton
        {...props}
        size='icon-xs'
        className={cn('text-muted-foreground', className)}
      >
        <IconPlaceholder
          lucide='XIcon'
          tabler='IconX'
          hugeicons='Cancel01Icon'
          phosphor='XIcon'
          remixicon='RiCloseLine'
          aria-hidden
        />
      </InputGroupButton>
    </span>
  )
}

export { PickerBoxEnd, pickerBoxClassName, PickerClear, PickerIcon, PickerTrigger }
