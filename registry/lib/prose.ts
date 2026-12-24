/*
 * How formatted text reads in Kino: the Markdown's look, which the Rich text
 * editor writes in too, so a note looks the same while it is written and once
 * it is shown.
 */

/** The text's column: blocks a line apart. */
const proseClassName =
  'flex min-w-0 flex-col gap-(--prose-gap,--spacing(3)) text-sm leading-6 text-pretty wrap-break-word'

const proseHeadingClassName = {
  1: 'mt-2 text-xl leading-7 font-medium tracking-tight text-balance first:mt-0',
  2: 'mt-2 text-lg leading-7 font-medium tracking-tight text-balance first:mt-0',
  3: 'mt-1 text-base font-medium text-balance first:mt-0',
  4: 'font-medium',
  5: 'font-medium',
  6: 'text-muted-foreground font-medium',
} as const

// The ring's corner and the code's box are in `em`, so they follow the text's size in a heading as in a paragraph.
const proseLinkClassName =
  'text-foreground font-medium underline decoration-foreground/30 underline-offset-4 transition-[text-decoration-color] duration-(--motion-press-duration) ease-(--motion-press-fade-easing) hover:decoration-foreground focus-visible:rounded-[min(var(--control-radius-xs),0.2em)] focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-hidden data-pending:no-underline'

const proseCodeClassName =
  'bg-muted rounded-[min(var(--control-radius-xs),0.375em)] px-[0.35em] py-[0.1em] font-mono text-[0.875em] [overflow-wrap:anywhere]'

/** Bold the writer asked for, the one weight above medium. */
const proseStrongClassName = 'font-semibold'

const proseQuoteClassName =
  'text-muted-foreground flex flex-col gap-(--prose-gap,--spacing(3)) border-s-2 border-line ps-3'

const proseListClassName = 'marker:text-muted-foreground flex list-disc flex-col gap-1'
const proseOrderedListClassName = 'list-decimal marker:tabular-nums'

// The marker's room is the item's own margin, so it sits on the item's start side in either direction.
const proseItemClassName = 'ms-5 ps-0.5 [&>ol]:mt-1 [&>ul]:mt-1'
/** A task's box takes the marker's place, at the start of the item's row. */
const proseTaskItemClassName = 'ms-0 flex list-none gap-2'
/** Puts a task's box level with its first line, at any line height. */
const proseTaskBoxClassName = 'mt-[calc((1lh-1rem)/2)]'

export {
  proseClassName,
  proseCodeClassName,
  proseHeadingClassName,
  proseItemClassName,
  proseLinkClassName,
  proseListClassName,
  proseOrderedListClassName,
  proseQuoteClassName,
  proseStrongClassName,
  proseTaskBoxClassName,
  proseTaskItemClassName,
}
