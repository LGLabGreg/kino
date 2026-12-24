import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'

import { cn } from '@/lib/utils'

/*
 * Pairs of a label and its value. As a table lines its columns up, text
 * starts and amounts end: `align='start'` sets the labels in one column and
 * starts every value on one line after it, and `align='end'` puts the values
 * on the end edge, as a receipt lines its amounts up over a total. In a
 * narrow column, under 18rem, each value goes under its label. Each row is as
 * tall as a control of the list's `size`, a small one by default, so an
 * action beside a value never makes its row taller than the rest, and a
 * row that holds an Inline edit of that size is as tall as the others.
 */

/** Above and below a row's text, so one line makes a row as tall as a control of the list's size. */
const rowPadding = 'py-[calc((var(--description-list-row)-1lh)/2)]'

const descriptionListVariants = cva(
  [
    // Its rows keep their height in a taller cell, such as beside a chart, rather than spread down it.
    'group/description-list @container/description-list grid w-full min-w-0 content-start gap-x-4 text-sm',
    // The first and last rows' padding sits outside, so the text lines up with what's around it.
    '-my-[calc((var(--description-list-row)-1lh)/2)]',
  ],
  {
    variants: {
      /** How tall each row stands: as a control of this size. `lg`, for key facts, sets its values at `text-base`. */
      size: {
        sm: '[--description-list-row:var(--control-height-sm)]',
        default: '[--description-list-row:var(--control-height)]',
        lg: '[--description-list-row:var(--control-height-lg)] text-base',
      },
      /** Where the values sit: on one line after the labels, or on the end edge. */
      align: {
        // The labels' column is as wide as the widest label, up to half the list.
        start: 'grid-cols-[fit-content(50%)_minmax(0,1fr)]',
        end: 'grid-cols-1',
      },
      /** A line above each row, as a spec sheet rules its facts. The rows' padding then sits inside the lines. */
      ruled: {
        true: 'my-0 *:border-t *:border-line',
        false: '',
      },
    },
    defaultVariants: { size: 'sm', align: 'start', ruled: false },
  },
)

function DescriptionList({
  className,
  size,
  align,
  ruled,
  ...props
}: ComponentProps<'dl'> & VariantProps<typeof descriptionListVariants>) {
  return (
    <dl
      data-slot='description-list'
      data-size={size ?? 'sm'}
      data-align={align ?? 'start'}
      className={cn(descriptionListVariants({ size, align, ruled }), className)}
      {...props}
    />
  )
}

const descriptionListItemVariants = cva(
  [
    'group/description-list-item col-span-full grid min-w-0 grid-cols-1 gap-x-4 gap-y-0.5',
    rowPadding,
    // A row that holds an Inline edit is as tall as its box, which pads its own value; the label keeps the padding.
    '@2xs/description-list:has-data-inline-edit:py-0',
    // At the start, every row shares the list's columns, so the values line up.
    '@2xs/description-list:group-data-[align=start]/description-list:grid-cols-subgrid',
    // At the end, the label keeps a share of the row, and the value takes what it needs of the rest.
    '@2xs/description-list:group-data-[align=end]/description-list:grid-cols-[minmax(min(6rem,33%),1fr)_minmax(0,auto)]',
  ],
  {
    variants: {
      variant: {
        default: '',
        /** The sum of the rows above it, under a line. */
        total: [
          'mt-[calc((var(--description-list-row)-1lh)/2)] border-t border-line font-medium',
          'forced-colors:border-[CanvasText]',
        ],
      },
    },
    defaultVariants: { variant: 'default' },
  },
)

/** A label and its value. */
function DescriptionListItem({
  className,
  variant,
  ...props
}: ComponentProps<'div'> & VariantProps<typeof descriptionListItemVariants>) {
  return (
    <div
      data-slot='description-list-item'
      data-variant={variant ?? 'default'}
      className={cn(descriptionListItemVariants({ variant }), className)}
      {...props}
    />
  )
}

/**
 * The label: muted, except a total's. A long one wraps. Beside `lg` values it
 * stays `text-sm`, on their line's height, so the two sit on one line.
 */
function DescriptionListTerm({ className, ...props }: ComponentProps<'dt'>) {
  return (
    <dt
      data-slot='description-list-term'
      className={cn(
        'text-muted-foreground min-w-0 text-pretty wrap-anywhere group-data-[variant=total]/description-list-item:text-foreground',
        'group-data-[size=lg]/description-list:text-sm/6',
        // Beside an Inline edit's box, centred on it; stacked above one, close to it as to any value.
        '@2xs/description-list:group-has-data-inline-edit/description-list-item:py-[calc((var(--description-list-row)-1lh)/2)]',
        className,
      )}
      {...props}
    />
  )
}

/**
 * The value, and its actions after it. A long unbroken word, such as an ID or
 * a URL, breaks rather than run out of the row.
 */
function DescriptionListDetails({ className, ...props }: ComponentProps<'dd'>) {
  return (
    <dd
      data-slot='description-list-details'
      className={cn(
        // A block, so its text flows, wraps and truncates as text; with an action, a row.
        'text-foreground min-w-0 tabular-nums wrap-anywhere',
        // Elements in the text, such as a badge, sit on the line's top, so they never make it taller.
        '*:align-top',
        'has-data-[slot=description-list-action]:flex has-data-[slot=description-list-action]:items-start has-data-[slot=description-list-action]:gap-2',
        '@2xs/description-list:group-data-[align=end]/description-list:justify-end @2xs/description-list:group-data-[align=end]/description-list:text-end',
        className,
      )}
      {...props}
    />
  )
}

const descriptionListActionVariants = cva(
  [
    // At the row's end, so a value that changes width never moves it; on the end edge, right after the value.
    'ms-auto flex shrink-0 items-center gap-1 -my-[calc((var(--control-height-xs)-1lh)/2)] @2xs/description-list:group-data-[align=end]/description-list:ms-0',
    // Beside an Inline edit, centred on its box.
    'group-has-data-inline-edit/description-list-item:my-[calc((var(--description-list-row)-var(--control-height-xs))/2)]',
  ],
  {
    variants: {
      /**
       * Shown while the pointer is over its row or something in the row has
       * focus, and always on a touch screen, which has no pointer to rest.
       */
      reveal: {
        true: 'opacity-0 transition-opacity duration-(--motion-press-duration) ease-(--motion-press-easing) group-hover/description-list-item:opacity-100 group-focus-within/description-list-item:opacity-100 pointer-coarse:opacity-100',
        false: '',
      },
    },
    defaultVariants: { reveal: false },
  },
)

/**
 * Buttons beside a value, such as Copy or Edit: an `xs` button takes no more
 * than a line's height, so its row stays as tall as the others. `reveal`
 * keeps them out of the way until the row is pointed at or reached.
 */
function DescriptionListAction({
  className,
  reveal,
  ...props
}: ComponentProps<'div'> & VariantProps<typeof descriptionListActionVariants>) {
  return (
    <div
      data-slot='description-list-action'
      className={cn(descriptionListActionVariants({ reveal }), className)}
      {...props}
    />
  )
}

/**
 * The value beside an action. An action makes the details a row, so a value
 * made of text and elements goes in here to flow as one, and to truncate.
 */
function DescriptionListValue({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      data-slot='description-list-value'
      className={cn('min-w-0 wrap-anywhere', className)}
      {...props}
    />
  )
}

export {
  DescriptionList,
  DescriptionListAction,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  DescriptionListValue,
  descriptionListActionVariants,
  descriptionListItemVariants,
  descriptionListVariants,
}
