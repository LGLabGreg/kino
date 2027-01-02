/**
 * The side padding every page block's content sits on, so blocks stacked on
 * one page line up at their edges. A block fills its container and never caps
 * its own width: the room it needs is the buyer's layout to give.
 *
 * A buyer sets it with `--page-gutter` on the page or around a block: `0` when
 * their own wrapper pads the page, or a width that lines Kino's content up
 * with their own centred sections. Unset, it is the density's
 * `--surface-padding-lg`, which grows to twice that as the block widens from
 * 45rem to 48rem: at one width it would jump, and a page beside a sidebar
 * crosses it as the sidebar closes. It is read as a fallback, never declared,
 * so a nested `data-density` still re-sizes it and the buyer's value takes
 * the place of the whole ramp.
 *
 * It goes on an element inside the block's `@container` root, never on the
 * root itself, whose query would read the box around the block. Its query has
 * no name, so chrome beside a block, such as a store's header above it, sits
 * in a container as wide as the block to step with it.
 */
export const pageGutterClassName =
  'px-(--page-gutter,clamp(var(--surface-padding-lg),calc(var(--surface-padding-lg)+(100cqw-45rem)*0.5),calc(var(--surface-padding-lg)*2)))'

/**
 * Columns side by side take the gutter on their outer sides only, and keep
 * the gutter's own widths where they meet, the seam, which a buyer's value
 * doesn't reach: their `0` would leave the columns touching.
 */
export const pageGutterEndClassName =
  'pe-(--page-gutter,clamp(var(--surface-padding-lg),calc(var(--surface-padding-lg)+(100cqw-45rem)*0.5),calc(var(--surface-padding-lg)*2)))'

export const pageGutterStartClassName =
  'ps-(--page-gutter,clamp(var(--surface-padding-lg),calc(var(--surface-padding-lg)+(100cqw-45rem)*0.5),calc(var(--surface-padding-lg)*2)))'

/**
 * The start side of a bar whose first control is a small icon button standing
 * before the words, such as a header's sidebar toggle: its icon sits on the
 * gutter's edge, and once the gutter has room for it the whole button sits
 * inside, so the words after it line up with the page's.
 */
export const pageGutterStartButtonClassName =
  'ps-[calc(var(--page-gutter,var(--surface-padding-lg))-(var(--control-height-sm)-1rem)/2)] @3xl:ps-[calc(var(--page-gutter,calc(var(--surface-padding-lg)*2))-var(--control-height-sm)-0.25rem)]'

/** The same on the end side, for a bar whose last control is the button. */
export const pageGutterEndButtonClassName =
  'pe-[calc(var(--page-gutter,var(--surface-padding-lg))-(var(--control-height-sm)-1rem)/2)] @3xl:pe-[calc(var(--page-gutter,calc(var(--surface-padding-lg)*2))-var(--control-height-sm)-0.25rem)]'

/**
 * A page that fills its width, such as a calendar's grid: its bar keeps the
 * narrow gutter on both sides at every width, so its controls never sit in
 * from a grid that runs to the edge.
 */
export const pageBarClassName = 'px-(--page-gutter,var(--surface-padding-lg))'

/** The same on the end side, for a header's search over such a page. */
export const pageBarEndClassName = 'pe-(--page-gutter,var(--surface-padding-lg))'

/** The seam on the start side, for a column whose start meets the column before it. */
export const pageSeamStartClassName =
  'ps-[clamp(var(--surface-padding-lg),calc(var(--surface-padding-lg)+(100cqw-45rem)*0.5),calc(var(--surface-padding-lg)*2))]'

/**
 * The first of two columns that sit side by side once the block passes
 * 48rem, and stand alone below it: the gutter on both sides, and the
 * seam on its end side once the second column sits beside it.
 */
export const pageGutterSplitClassName =
  'ps-(--page-gutter,clamp(var(--surface-padding-lg),calc(var(--surface-padding-lg)+(100cqw-45rem)*0.5),calc(var(--surface-padding-lg)*2))) pe-(--page-gutter,clamp(var(--surface-padding-lg),calc(var(--surface-padding-lg)+(100cqw-45rem)*0.5),calc(var(--surface-padding-lg)*2))) @3xl:pe-[calc(var(--surface-padding-lg)*2)]'

/** For a surface inside a block that isn't the page, such as a drawer: the gutter's own widths, whatever the buyer set. */
export const pageGutterResetClassName = '[--page-gutter:initial]'

/** For a page block inside a surface with a padding of its own, such as comments in a drawer: neither the gutter nor the page's padding. */
export const pageGutterNoneClassName = '[--page-gutter:0px] [--page-padding:0px]'

/** The gutter as scroll padding, so a scroller that sits on the gutter snaps and scrolls to it. */
export const pageGutterScrollClassName =
  'scroll-px-(--page-gutter,clamp(var(--surface-padding-lg),calc(var(--surface-padding-lg)+(100cqw-45rem)*0.5),calc(var(--surface-padding-lg)*2)))'

/**
 * The top and bottom padding of an app page, such as a settings screen or a
 * dashboard: the gutter's own widths, so its content sits as far from its top
 * and bottom as from its sides. A buyer sets it with `--page-padding`, read as
 * a fallback as `--page-gutter` is: `0` when their own layout pads the page.
 * It goes inside the block's `@container` root, as the gutter does.
 *
 * A frame whose header is the page's title, such as a screen's, declares
 * `--page-padding-under-title`, so a page starts closer under it than one
 * that brings its own title. The buyer's `--page-padding` still comes first.
 */
export const pagePaddingClassName =
  'pt-(--page-padding,var(--page-padding-under-title,clamp(var(--surface-padding-lg),calc(var(--surface-padding-lg)+(100cqw-45rem)*0.5),calc(var(--surface-padding-lg)*2)))) pb-(--page-padding,clamp(var(--surface-padding-lg),calc(var(--surface-padding-lg)+(100cqw-45rem)*0.5),calc(var(--surface-padding-lg)*2)))'

/** The page padding's top alone, for a page whose top and bottom sit on different elements. */
export const pagePaddingTopClassName =
  'pt-(--page-padding,var(--page-padding-under-title,clamp(var(--surface-padding-lg),calc(var(--surface-padding-lg)+(100cqw-45rem)*0.5),calc(var(--surface-padding-lg)*2))))'

/** The page padding's bottom alone. */
export const pagePaddingBottomClassName =
  'pb-(--page-padding,clamp(var(--surface-padding-lg),calc(var(--surface-padding-lg)+(100cqw-45rem)*0.5),calc(var(--surface-padding-lg)*2)))'

/**
 * The top and bottom padding of a marketing section, such as a hero or a
 * pricing table, roomier than an app page's so sections stacked on a page
 * breathe. A buyer sets it with `--section-padding`.
 */
export const sectionPaddingClassName =
  'py-(--section-padding,calc(var(--surface-padding-lg)*3)) @3xl:py-(--section-padding,calc(var(--surface-padding-lg)*5))'

/** The section padding's top alone, for a section whose top and bottom sit on different elements. */
export const sectionPaddingTopClassName =
  'pt-(--section-padding,calc(var(--surface-padding-lg)*3)) @3xl:pt-(--section-padding,calc(var(--surface-padding-lg)*5))'

/** The section padding's bottom alone. */
export const sectionPaddingBottomClassName =
  'pb-(--section-padding,calc(var(--surface-padding-lg)*3)) @3xl:pb-(--section-padding,calc(var(--surface-padding-lg)*5))'
