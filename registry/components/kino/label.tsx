'use client'

import { Label as LabelPrimitive } from '@ui-sdk/react/label'
import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'

import { cn } from '@/lib/utils'

/** A label's look: `sm` is quieter, for a field among several in a compact filter. */
const labelVariants = cva(
  'flex items-center gap-2 leading-5 select-none group-data-disabled/field:opacity-50 peer-disabled:opacity-50 has-disabled:opacity-50',
  {
    variants: {
      size: {
        default: 'text-sm font-medium',
        sm: 'text-muted-foreground text-xs font-normal',
      },
    },
    defaultVariants: { size: 'default' },
  },
)

const labelClassName = labelVariants()

/** Names any control by its `htmlFor` or by holding it, and a press on it reaches the control. */
function Label({
  className,
  size,
  ...props
}: Omit<ComponentProps<typeof LabelPrimitive>, 'className'> & {
  className?: string
} & VariantProps<typeof labelVariants>) {
  return <LabelPrimitive className={cn(labelVariants({ size }), className)} {...props} />
}

export { Label, labelClassName, labelVariants }
