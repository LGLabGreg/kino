'use client'

import { Button } from '@/registry/components/kino/button'
import { CollapsibleIndicator } from '@/registry/components/kino/collapsible'
import { Progress } from '@/registry/components/kino/progress'
import { SkeletonText } from '@/registry/components/kino/skeleton'
import { useSpinner } from '@/registry/components/kino/spinner'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import { columnResize, type ColumnResizeReason } from '@/registry/lib/column-resize'
import { CutTooltip } from '@/registry/lib/cut'
import { flowItemClassName, followFlow } from '@/registry/lib/flow'
import {
  faintSunkColorClassName,
  rowLitBaseClassName,
  rowTintPaintClassName,
  tintedRowTextClassName,
} from '@/registry/lib/highlight'
import { markMounted, mergeRefs } from '@/registry/lib/refs'
import { followColumns, followHeight } from '@/registry/lib/resize'
import {
  followEdges,
  revealBehavior,
  scrollRegionRingClassName,
  useScrollRegion,
} from '@/registry/lib/scroll'
import type { ChangeDetails } from '@ui-sdk/core'
import { usePart, usePrimitive } from '@ui-sdk/react/primitive'
import { cva, type VariantProps } from 'class-variance-authority'
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useEffect,
  useId,
  type CSSProperties,
  useMemo,
  useRef,
  useState,
} from 'react'

import { cn } from '@/lib/utils'

/*
 * A table whose rows light under the pointer and with focus, and picked rows
 * tint. A tinted band holds the header
 * and the footer, and a hairline runs between rows. When rows come, go or reorder,
 * each one glides to its new place on `layout` and one that leaves fades
 * where it was on `exit`, while the box follows the table's height, so an
 * empty state that takes the rows' place never makes the page jump. A wide
 * table scrolls sideways, its edges fading while columns are hidden past
 * them; a tall one scrolls under a sticky header.
 */

/** The id of what names the table, for its scroll region to take the same name. */
const tableIdOf = (scroller: HTMLElement) => {
  const table = scroller.querySelector('table')
  if (!table) return undefined
  const caption = table.querySelector(':scope > caption')
  if (caption) return caption.id
  // A name is followed only one step: point at what names the table, not at the table.
  return (
    table.getAttribute('aria-labelledby') ??
    (table.hasAttribute('aria-label') ? table.id : undefined)
  )
}

/** Where focus goes when the box stops scrolling while focused: the table's first control, else the table. */
const tableFocusOf = (scroller: HTMLElement) => {
  const table = scroller.querySelector('table')
  const control = table?.querySelector<HTMLElement>(
    'a[href], button:not(:disabled), input:not(:disabled), select, textarea, [tabindex]:not([tabindex="-1"])',
  )
  if (control || !table) return control
  table.tabIndex = -1
  return table
}

/**
 * Scrolls what takes focus out from under a sticky column, which would cover
 * it and its ring: the browser counts it as in view. Returns a function that
 * stops.
 */
/**
 * How far, in px along the x axis, to scroll so `box` sits clear of a
 * column pinned at `pinned`, with 8px for its focus ring; 0 when it already
 * is. A column left of `middle` is pinned to the left edge, so `box`
 * belongs to its right, and one right of it the reverse.
 */
function clearOfPinned(
  box: { left: number; right: number },
  pinned: { left: number; right: number; width: number },
  middle: number,
): number {
  if (pinned.left + pinned.width / 2 < middle) {
    return box.left < pinned.right + 8 ? box.left - pinned.right - 8 : 0
  }
  return box.right > pinned.left - 8 ? box.right - pinned.left + 8 : 0
}

function keepFocusInView(scroller: HTMLElement): () => void {
  const clear = (event: FocusEvent) => {
    const target = event.target
    if (!(target instanceof HTMLElement) || target.closest('[data-sticky]')) return
    const box = target.getBoundingClientRect()
    const row = target.closest('tr')
    if (!row) return
    const middle = scroller.getBoundingClientRect().left + scroller.clientWidth / 2
    let delta = 0
    for (const cell of row.querySelectorAll<HTMLElement>(':scope > [data-sticky]')) {
      delta = clearOfPinned(box, cell.getBoundingClientRect(), middle) || delta
    }
    if (delta !== 0)
      scroller.scrollBy({ left: delta, behavior: revealBehavior(scroller) })
  }
  scroller.addEventListener('focusin', clear)
  return () => scroller.removeEventListener('focusin', clear)
}

// The heads whose width followResizable gave them, as laid out, rather than a resize.
// Kept across mounts, since a remount finds the widths an earlier one set.
const ours = new WeakSet<Element>()

/**
 * A table with a resizable column lays out by its columns' widths: each head
 * without one of its own keeps the width it was laid out at, and the table
 * is as wide as its columns together. Returns a function that stops.
 */
function followResizable(table: HTMLTableElement): () => void {
  const heads = () => [
    ...table.querySelectorAll<HTMLTableCellElement>(
      ':scope > thead > tr:first-child > th',
    ),
  ]
  const set = (element: HTMLElement, name: string, value: string) => {
    if (element.style.getPropertyValue(name) !== value)
      element.style.setProperty(name, value)
  }
  const widthOf = (head: HTMLElement) =>
    Number.parseFloat(head.style.getPropertyValue('--column-width'))
  const update = () => {
    const all = heads()
    if (!all.some((head) => head.hasAttribute('data-resizable'))) {
      delete table.dataset.resizable
      table.style.removeProperty('--table-width')
      return
    }
    // A table with no layout (mounted hidden) has no widths to keep yet.
    if (table.getBoundingClientRect().width === 0) return
    const unsized = all.filter((head) => !head.style.getPropertyValue('--column-width'))
    if (unsized.length > 0) {
      // Measured as the table lays them out on its own, then kept. A width still
      // gliding would be measured where it was, and the columns would glide to it.
      table.dataset.measuring = ''
      delete table.dataset.resizable
      // Within the bounds of a column that resizes, so its handle never reads out of them.
      const widths = unsized.map((head) => {
        const width = head.getBoundingClientRect().width
        const handle = head.querySelector(':scope > [data-slot=column-resize]')
        if (!handle) return width
        const min = Number(handle.getAttribute('aria-valuemin') ?? 0)
        const max = Number(handle.getAttribute('aria-valuemax') ?? Infinity)
        return Math.min(Math.max(width, min), max)
      })
      unsized.forEach((head, index) => {
        ours.add(head)
        set(head, '--column-width', `${widths[index]}px`)
      })
    }
    // A handle whose column hasn't been resized reads out the width it was laid out at.
    for (const head of all) {
      const handle = head.querySelector<HTMLElement>(':scope > [data-slot=column-resize]')
      const width = String(Math.round(widthOf(head)))
      if (handle && handle.getAttribute('aria-valuenow') !== width) {
        handle.setAttribute('aria-valuenow', width)
      }
    }
    set(table, '--table-width', `${all.reduce((sum, head) => sum + widthOf(head), 0)}px`)
    if (!table.hasAttribute('data-resizable')) table.dataset.resizable = ''
    if (table.hasAttribute('data-measuring')) {
      // The kept widths take hold before the transition comes back.
      table.getBoundingClientRect()
      delete table.dataset.measuring
    }
  }
  /** Lays out again the widths this code kept, once fonts have loaded, a hidden table shows or the density changes. */
  const remeasure = () => {
    for (const head of heads()) {
      if (ours.has(head)) head.style.removeProperty('--column-width')
    }
    update()
  }
  update()
  // Only the header holds the widths: the body's rows write styles on every glide.
  const changes = new MutationObserver(update)
  const watchHead = () => {
    if (!table.tHead) return
    changes.observe(table.tHead, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['style', 'data-resizable', 'aria-valuenow'],
    })
  }
  watchHead()
  const sections = new MutationObserver(() => {
    changes.disconnect()
    watchHead()
    update()
  })
  sections.observe(table, { childList: true })
  let shown = table.getBoundingClientRect().width > 0
  // The header's height changes only with the density, whose padding the kept widths were measured with.
  const headHeight = () => table.tHead?.getBoundingClientRect().height ?? 0
  let head = headHeight()
  const sizes = new ResizeObserver(() => {
    const now = table.getBoundingClientRect().width > 0
    const height = headHeight()
    if (now && (!shown || height !== head)) remeasure()
    shown = now
    head = height
  })
  sizes.observe(table)
  let live = true
  void document.fonts?.ready.then(() => {
    if (live) remeasure()
  })
  return () => {
    live = false
    changes.disconnect()
    sections.disconnect()
    sizes.disconnect()
  }
}

/**
 * What frames the table, and how far in its first and last columns sit
 * (`--table-edge`). `surface`: the Card around it, which its bands reach
 * across, its words a surface's padding in. `own`: a border and corners of its
 * own, for a table that stands alone, as in an answer or a page of docs.
 * `none`: no frame, for a document: the header's band is a rounded strip
 * that reaches past the words, so they line up with the headings around it.
 */
const tableFrameVariants = cva(
  'relative flex w-full min-w-0 flex-col overflow-clip bg-inherit',
  {
    variants: {
      frame: {
        surface: '[--table-edge:var(--surface-padding)]',
        own: 'rounded-(--surface-radius) border [--table-edge:var(--surface-padding)]',
        none: '-mx-(--table-edge) w-[calc(100%+2*var(--table-edge))] [--table-edge:var(--control-padding)]',
      },
    },
    defaultVariants: { frame: 'surface' },
  },
)

// The bands' tint, the Card's and the Panel's footers' half of the muted
// colour, over whatever the table sits on, so the sticky header stays opaque
// (its cells inherit that colour under the tint).
const tableClassName =
  'group/table relative w-full caption-bottom border-separate border-spacing-0 bg-inherit text-sm [--table-band:color-mix(in_oklab,var(--muted)_50%,transparent)] data-resizable:table-fixed data-resizable:w-(--table-width)'

function Table({
  className,
  containerClassName,
  frame = 'surface',
  loading = false,
  scroll = true,
  visibleRows,
  ref,
  id,
  ...props
}: Omit<ComponentProps<'table'>, 'frame'> & {
  /** What frames it: the Card it sits in, a border of its own, or nothing, as in a document. */
  frame?: 'surface' | 'own' | 'none'
  /** Sizes the box the table scrolls in: a `max-h-` makes the header stick. */
  containerClassName?: string
  /**
   * New rows are on their way: the rows there are stay, readable, and a
   * line slides along the header's edge once it lasts 200ms, for at least
   * 300ms. Before the first rows arrive, show a `TableSkeleton` in the body.
   */
  loading?: boolean
  /**
   * `false` for a table that never outgrows its width: it doesn't scroll in
   * a box of its own, so its header sticks to the page as the page scrolls.
   */
  scroll?: boolean
  /**
   * Shows that many body rows and half the next, then scrolls under the
   * header, which stays. For rows of one line.
   */
  visibleRows?: number
}) {
  const busy = useSpinner(loading)
  // The line mounts the first time the table loads, and stays to fade out.
  const [hasLoaded, setHasLoaded] = useState(loading)
  if (loading && !hasLoaded) setHasLoaded(true)
  const frameRef = useRef<HTMLDivElement>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const tableRef = useRef<HTMLTableElement>(null)
  const areaRef = useRef<HTMLDivElement>(null)
  const ownId = useId()
  const region = useScrollRegion(scrollerRef, {
    contentRef: tableRef,
    axis: 'both',
    labelledBy: tableIdOf,
    refocus: tableFocusOf,
  })

  useEffect(() => {
    const frame = frameRef.current
    const scroller = scrollerRef.current
    const table = tableRef.current
    const area = areaRef.current
    if (!frame || !scroller || !table || !area) return
    const stops = [
      markMounted(table),
      followEdges(scroller, table),
      // The rows' clip follows the table's height, inside the box that scrolls:
      // rows not yet shown, and the copies of rows still leaving, are clipped
      // as the height glides, never something to scroll to.
      followHeight(area, table),
      // The footer and caption glide with the bottom edge of the rows above them.
      followFlow(table, 'tbody, tfoot, caption'),
      followResizable(table),
      keepFocusInView(scroller),
    ]
    return () => {
      for (const stop of stops) stop?.()
    }
  }, [])
  const tableRefs = useMemo(() => mergeRefs(tableRef, ref), [ref])

  return (
    <div
      ref={frameRef}
      data-slot='table-container'
      className={cn(
        scrollRegionRingClassName,
        tableFrameVariants({ frame }),
        visibleRows !== undefined &&
          'max-h-[calc(var(--control-height)+var(--control-height-lg)*var(--table-visible-rows)+1px)]',
        containerClassName,
      )}
      style={
        visibleRows === undefined
          ? undefined
          : ({
              '--table-visible-rows': visibleRowsOf(visibleRows),
            } as CSSProperties)
      }
    >
      <div
        ref={scrollerRef}
        data-slot='table-scroller'
        {...region}
        // Its padding keeps what Tab scrolls to clear of the sticky header.
        className={cn(
          'group/table-scroller min-h-0 flex-auto bg-inherit [--sticky-head:calc(var(--control-height)+1px)] scroll-pt-(--sticky-head) focus-visible:outline-hidden',
          // Clipped, not scrolled, so the page is what the header sticks to.
          scroll
            ? 'scrollbar-thin overflow-auto overscroll-x-contain'
            : // The page scrolls it: its header sticks `--table-sticky-top` below the page's top, under an app's own header, and a row brought to the top stops below both.
              'overflow-x-clip [&_thead]:top-(--table-sticky-top,0px) [&_tbody>tr]:scroll-mt-[calc(var(--table-sticky-top,0px)+var(--control-height)+1px)]',
        )}
      >
        {/* It clips the rows to the table's height as it glides, without
            scrolling, so the header still sticks to the box. */}
        <div
          ref={areaRef}
          className='relative isolate w-fit min-w-full overflow-clip bg-inherit transition-[height] duration-(--motion-layout-duration) ease-(--motion-layout-easing) motion-reduce:transition-none'
        >
          <table
            ref={tableRefs}
            id={id ?? ownId}
            data-slot='table'
            data-frame={frame}
            data-loading={busy ? '' : undefined}
            aria-busy={loading || undefined}
            className={cn(tableClassName, className)}
            {...props}
          />
        </div>
      </div>
      {/* While new rows load, a line slides along the header's bottom edge;
          the table says it is busy, so the line itself isn't read. */}
      {hasLoaded ? (
        <div
          aria-hidden
          data-slot='table-loading'
          className='pointer-events-none absolute inset-x-0 top-[calc(var(--control-height)-1px)] z-40'
        >
          <Progress
            value={busy ? null : 0}
            className='[&_[data-slot=progress-track]]:h-0.5 [&_[data-slot=progress-track]]:bg-transparent'
          />
        </div>
      ) : null}
    </div>
  )
}

/**
 * How a row moves: it glides to a new place on `layout` (`followFlow`),
 * fades in on `enter` once its body has painted, and its copy fades where it
 * was on `exit`, finishing a glide it was on.
 */

/**
 * A column that stays in view at the table's start or end edge as the rest
 * scrolls under it, with a line along its inner edge once something is
 * hidden past it.
 */
const stickyClassName = {
  start:
    'sticky start-0 z-10 bg-inherit after:pointer-events-none after:absolute after:inset-y-0 after:end-0 after:w-px after:bg-line after:opacity-0 after:transition-opacity after:duration-(--motion-enter-duration) after:ease-(--motion-enter-easing) forced-colors:after:bg-[CanvasText] group-data-edge-start/table-scroller:after:opacity-100',
  end: 'sticky end-0 z-10 bg-inherit after:pointer-events-none after:absolute after:inset-y-0 after:start-0 after:w-px after:bg-line after:opacity-0 after:transition-opacity after:duration-(--motion-enter-duration) after:ease-(--motion-enter-easing) forced-colors:after:bg-[CanvasText] group-data-edge-end/table-scroller:after:opacity-100',
} as const

/** In the body or the foot, where a `TableHead` is a row's header. */
const InBodyContext = createContext(false)

// The first and last columns sit `--table-edge` in, so they line up with
// what is above the table. A header of column labels is a band, its tint
// painted over the cell's own inherited colour, with a rule under it; with no
// frame, a strip with rounded ends and no rule, which forced colours keep,
// since they drop the band. A header of several rows, such as plans with
// their prices, is no row of labels: it takes the rule and no band.
const headClassName =
  'group/head relative group-has-[th[data-resizable]]/table:px-[calc(var(--control-padding)*0.8+12px)] group-has-[th[data-resizable]]/table:first:ps-(--table-edge) group-data-resizable/table:w-(--column-width) group-data-resizing/table:[transition:none] group-data-measuring/table:[transition:none] in-data-columns-moving:overflow-clip text-muted-foreground h-(--control-height) border-b border-line [thead:not(:has(>tr+tr))>tr>&]:[background-image:linear-gradient(var(--table-band),var(--table-band))] px-(--control-padding) text-start align-middle has-[>span>[role=checkbox]]:leading-0 text-xs font-medium whitespace-nowrap [transition:width_var(--motion-layout-duration)_var(--motion-layout-easing),background-color_var(--motion-press-duration)_var(--motion-press-fade-easing)] motion-reduce:[transition:background-color_var(--motion-press-duration)_var(--motion-press-fade-easing)] first:ps-(--table-edge) last:pe-(--table-edge) group-data-[frame=none]/table:[thead:not(:has(>tr+tr))>tr>&]:border-b-0 forced-colors:group-data-[frame=none]/table:[thead:not(:has(>tr+tr))>tr>&]:border-b group-data-[frame=none]/table:[thead:not(:has(>tr+tr))>tr>&]:first:rounded-s-(--item-radius) group-data-[frame=none]/table:[thead:not(:has(>tr+tr))>tr>&]:last:rounded-e-(--item-radius)'

const cellClassName = cn(
  rowTintPaintClassName,
  'group-has-[th[data-resizable]]/table:px-[calc(var(--control-padding)*0.8+12px)] group-has-[th[data-resizable]]/table:first:ps-(--table-edge) group-data-resizable/table:overflow-hidden group-data-resizable/table:text-ellipsis in-data-columns-moving:overflow-clip h-(--control-height-lg) px-(--control-padding) py-(--cell-padding) align-middle has-[>[role=checkbox]]:leading-0 whitespace-nowrap first:ps-(--table-edge) last:pe-(--table-edge)',
)

/** Sticks to the top of a table that scrolls, over what passes under it. */
function TableHeader({ className, ...props }: ComponentProps<'thead'>) {
  return (
    <thead
      data-slot='table-header'
      className={cn('sticky top-0 z-30 bg-inherit', className)}
      {...props}
    />
  )
}

function TableBody({ className, ref, children, ...props }: ComponentProps<'tbody'>) {
  const bodyRef = useRef<HTMLTableSectionElement>(null)
  useEffect(() => {
    const body = bodyRef.current
    const table = body?.closest('table')
    if (!body || !table) return
    // Columns first, so a row that leaves takes the widths they had.
    const stopColumns = followColumns(table)
    // A row put back while its copy still leaves (re-expanded mid-close) turns back from where it got to.
    const stopFlow = followFlow(body, 'tr', { key: 'data-row-id' })
    // Rows fade in once the body has painted: a body put in fresh, as rows
    // swap on a page turn, shows its rows at once.
    const stopMounted = markMounted(body)
    // The resize guide runs the body's height, never through the footer or caption.
    const sized = new ResizeObserver(() =>
      table.style.setProperty('--table-body-height', `${body.offsetHeight}px`),
    )
    sized.observe(body)
    return () => {
      sized.disconnect()
      table.style.removeProperty('--table-body-height')
      stopColumns()
      stopFlow()
      stopMounted?.()
    }
  }, [])
  const bodyRefs = useMemo(() => mergeRefs(bodyRef, ref), [ref])
  return (
    <tbody
      ref={bodyRefs}
      data-slot='table-body'
      className={cn('group/flow relative isolate bg-inherit', className)}
      {...props}
    >
      <InBodyContext value>{children}</InBodyContext>
    </tbody>
  )
}

function TableFooter({ className, children, ...props }: ComponentProps<'tfoot'>) {
  return (
    <tfoot
      data-slot='table-footer'
      className={cn(
        'bg-inherit font-medium transition-[translate] duration-(--motion-layout-duration) ease-(--motion-layout-easing) motion-reduce:transition-none data-[flow=start]:transition-none [&>tr>*]:border-t [&>tr>*]:border-line [&>tr>*]:[background-image:linear-gradient(var(--table-band),var(--table-band))]',
        className,
      )}
      {...props}
    >
      {/* A row's header in the foot, such as a total's name, reads as the body's do. */}
      <InBodyContext value>{children}</InBodyContext>
    </tfoot>
  )
}

const tableHeadVariants = cva('', {
  variants: {
    variant: {
      default: '',
      // A row's name that reads as words rather than a key, such as a setting's: regular weight, and it wraps.
      label: 'font-normal whitespace-normal',
      // The same, quieter, for a row that sets the rows under it, such as All.
      quiet: 'font-normal whitespace-normal text-muted-foreground',
    },
  },
  defaultVariants: { variant: 'default' },
})

const tableRowVariants = cva(
  [
    flowItemClassName,
    // Opaque, so rows that cross as they reorder, and the copies of rows that leave, don't show through.
    'bg-inherit',
    // Picked rows sink, a layer over each cell's own colour, so a sticky cell stays opaque.
    faintSunkColorClassName,
    'forced-colors:[&[data-selected]]:text-[HighlightText] [&[data-selected]>*]:bg-[image:linear-gradient(var(--sunk),var(--sunk))] forced-colors:[&[data-selected]>*]:bg-none forced-colors:[&[data-selected]>*]:bg-[Highlight] forced-colors:[&[data-selected]>*]:forced-color-adjust-none forced-colors:[&[data-selected]>*]:text-[HighlightText] forced-colors:[&[data-selected]_*]:text-[HighlightText]',
    // Drawn clear, so a browser repaints the digits of a rolling number, and drops the box it drew behind each.
    'forced-colors:[&[data-selected]_*]:[text-shadow:0_0_transparent]',
    // A hairline above every row that follows another, not counting the
    // copies of rows that leave, which fade where they were.
    'in-data-[slot=table-body]:[[data-slot=table-row]:not([data-leaving])~&>*]:border-t [[data-slot=table-row]:not([data-leaving])~&>*]:border-line',
    tintedRowTextClassName,
    // A body row lights under the pointer and with focus inside it, and its cells paint the tint,
    // over their own colour, a picked row's included. A header's row doesn't light.
    rowLitBaseClassName,
    'in-data-[slot=table-body]:hover:[--tint:var(--tint-lit)] in-data-[slot=table-body]:hover:[--tint-span:0] in-data-[slot=table-body]:hover:[--muted-foreground:var(--tint-text)]',
    'in-data-[slot=table-body]:has-focus-visible:[--tint:var(--tint-lit)] in-data-[slot=table-body]:has-focus-visible:[--tint-span:0] in-data-[slot=table-body]:has-focus-visible:[--muted-foreground:var(--tint-text)]',
  ],
  {
    variants: {
      variant: {
        default: '',
        // Tints its cells as the header does, over their own colour, for a row
        // that heads the rows under it, such as a section's.
        band: '[&>*]:[background-image:linear-gradient(var(--table-band),var(--table-band))]',
      },
    },
    defaultVariants: { variant: 'default' },
  },
)

/** `selected` tints the row, for one picked. */
function TableRow({
  className,
  selected = false,
  variant,
  ...props
}: ComponentProps<'tr'> & { selected?: boolean } & VariantProps<
    typeof tableRowVariants
  >) {
  return (
    <tr
      data-slot='table-row'
      data-selected={selected ? '' : undefined}
      data-variant={variant ?? undefined}
      className={cn(tableRowVariants({ variant }), className)}
      {...props}
    />
  )
}

/**
 * `numeric` lines the column up at its end edge in figures of one width.
 * With `onSort`, its label is a button that sorts the column.
 */
function TableHead({
  className,
  variant,
  numeric = false,
  sort,
  sortIndex,
  onSort,
  sticky,
  width,
  minWidth = 64,
  maxWidth = 800,
  onWidthChange,
  resizeLabel,
  style,
  children,
  ...props
}: ComponentProps<'th'> &
  VariantProps<typeof tableHeadVariants> & {
    numeric?: boolean
    /** How the column is sorted now: give it with `onSort`. */
    sort?: 'ascending' | 'descending' | 'none'
    /** Its place in a sort by several columns, from 1: shown beside the arrow. */
    sortIndex?: number
    /** Called when its label is pressed; Shift may add the column to the sort. */
    onSort?: (event: { shiftKey: boolean }) => void
    /** Keeps the column in view at the table's start or end edge as the rest scrolls; give its cells the same. */
    sticky?: 'start' | 'end'
    /** The column's width in px, once resized: its laid-out width until then. */
    width?: number
    /** The narrowest a resize takes it, in px. */
    minWidth?: number
    /** The widest a resize takes it, in px. */
    maxWidth?: number
    /** With it, the column's end edge drags, and its handle takes the arrow keys, to resize it; undefined puts it back. `details.reason` says how, and `details.cancel()` refuses it. */
    onWidthChange?: (
      width: number | undefined,
      details: ChangeDetails<ColumnResizeReason>,
    ) => void
    /** The handle’s name: “Resize”, the label and “column” by default, so no column’s name sits inside another’s, as Customer’s would in Customer since. */
    resizeLabel?: string
  }) {
  // In the body, a row's header reads as a cell of its row.
  const inBody = use(InBodyContext)
  const sorted = sort === 'ascending' || sort === 'descending'
  const resizable = onWidthChange !== undefined && !inBody
  // With a sort button or a resize handle in it, the column is named by its
  // label alone, never by what those say they do.
  const labelId = useId()
  const ownName = onSort !== undefined || resizable
  return (
    <th
      data-slot='table-head'
      data-sticky={sticky}
      data-resizable={resizable ? '' : undefined}
      // Only the column that sorts first is named as sorted.
      aria-sort={sorted && (sortIndex ?? 1) === 1 ? sort : undefined}
      aria-labelledby={ownName ? labelId : undefined}
      style={
        width === undefined
          ? style
          : ({ ...style, '--column-width': `${width}px` } as CSSProperties)
      }
      className={cn(
        inBody ? cn(cellClassName, 'text-start font-medium') : headClassName,
        numeric && 'text-end tabular-nums',
        sticky && stickyClassName[sticky],
        // The header row's sticky cell sits over the body's.
        sticky && !inBody && 'z-20',
        tableHeadVariants({ variant }),
        className,
      )}
      {...props}
    >
      {ownName ? (
        <span id={labelId} hidden>
          {children}
        </span>
      ) : null}
      {onSort ? (
        <TableSortButton
          sort={sort ?? 'none'}
          sortIndex={sortIndex}
          numeric={numeric}
          onSort={onSort}
        >
          {children}
        </TableSortButton>
      ) : children == null || children === false ? null : (
        // In a column narrowed below it, the label truncates, and shows whole under the pointer.
        <CutTooltip
          render={
            <span
              data-cut
              className='group-data-resizable/table:block group-data-resizable/table:truncate'
            >
              {children}
            </span>
          }
        />
      )}
      {resizable ? (
        <TableResizeHandle
          label={
            resizeLabel ??
            (typeof children === 'string' ? `Resize ${children} column` : 'Resize column')
          }
          name={typeof children === 'string' ? children : 'Column'}
          width={width}
          minWidth={minWidth}
          maxWidth={maxWidth}
          onWidthChange={onWidthChange}
        />
      ) : null}
    </th>
  )
}

/**
 * The edge of a column that resizes it: a separator a pointer drags, the
 * arrow keys move (Shift for farther), Home and End take to its bounds, and
 * Enter or a double press puts back.
 */
function TableResizeHandle({
  label,
  name,
  width,
  minWidth,
  maxWidth,
  keysOnly,
  fit,
  onWidthChange,
}: {
  label: string
  name: string
  width: number | undefined
  minWidth: number
  maxWidth: number
  /** Reached by a grid's F2 from its head, never by Tab. */
  keysOnly?: boolean
  /** The width a double press or Enter gives it, such as its widest value: the width it was laid out at by default. */
  fit?: () => number
  onWidthChange: (
    width: number | undefined,
    details: ChangeDetails<ColumnResizeReason>,
  ) => void
}) {
  const resize = usePrimitive(columnResize, {
    width: width ?? null,
    name,
    min: minWidth,
    max: maxWidth,
    keysOnly,
    fit,
    onWidthChange: (next, details) => onWidthChange(next ?? undefined, details),
  })
  return usePart(
    resize,
    'root',
    {},
    {
      'aria-label': label,
      // 24px across the column's edge: a resizable table gives every column 12px of room beside it.
      // Its divider shows in the band, so the table reads as one that drags, except on the
      // table's end edge, where it shows under its own pointer; it darkens under the pointer and,
      // dragged, runs the band's height, with a guide down the body's rows. Each line is the whole pixel
      // just past the column's padding edge, its border where it has one, never half a pixel either side.
      className:
        'absolute inset-y-0 -end-3 z-10 w-6 cursor-col-resize touch-none rounded-(--control-radius-xs) after:absolute after:inset-y-2 after:start-1/2 after:w-px after:bg-line after:transition-[opacity,background-color] after:duration-(--motion-press-duration) after:ease-(--motion-press-fade-easing) [:last-child>&:not(:hover):not(:focus-visible):not([data-dragging])]:after:opacity-0 group-hover/head:after:bg-muted-foreground before:pointer-events-none before:absolute before:top-full before:start-1/2 before:h-(--table-body-height,100vh) before:w-px before:bg-primary/35 before:opacity-0 before:transition-opacity before:duration-(--motion-press-duration) before:ease-(--motion-press-fade-easing) focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset forced-colors:focus-visible:-outline-offset-2 focus-visible:outline-hidden data-dragging:after:inset-y-0 data-dragging:after:bg-primary data-dragging:before:opacity-100 forced-colors:after:bg-[CanvasText] forced-colors:before:bg-[CanvasText]',
    },
    'span',
  )
}

/**
 * How far a sort button's padding and border reach past its label on each
 * side, as `--table-sort-overhang`: set on an element around the button,
 * such as its head, what sits beside the button reads it to stay clear.
 */
const tableSortOverhangClassName =
  '[--table-sort-overhang:calc(var(--control-padding)*0.8+1px)]'

/** A head's label as a button, with the arrow that says which way the column is sorted. */
function TableSortButton({
  sort,
  sortIndex,
  numeric,
  onSort,
  tabIndex,
  children,
}: {
  sort: 'ascending' | 'descending' | 'none'
  sortIndex?: number
  numeric: boolean
  onSort: (event: { shiftKey: boolean }) => void
  /** -1 where a grid's arrows reach the header instead of Tab. */
  tabIndex?: number
  children: ReactNode
}) {
  const sorted = sort !== 'none'
  // Always there, so the label never moves when the arrow appears; it turns to
  // say which way, and shows faintly on hover before a sort. It sits in the
  // Button's own icon slot: before the label in a column of numbers, so the
  // label lines up with the figures at the column's end, and after it otherwise.
  const arrow = (
    <span
      aria-hidden
      data-icon={numeric ? 'inline-start' : 'inline-end'}
      className='flex items-center gap-0.5 opacity-0 transition-opacity duration-(--motion-press-duration) ease-(--motion-press-easing) group-hover/sort:opacity-50 group-focus-visible/sort:opacity-50 group-data-sorted/sort:opacity-100'
    >
      <span
        data-slot='table-sort-arrow'
        className={cn(
          'flex transition-[rotate] duration-(--motion-morph-duration) ease-(--motion-morph-easing) motion-reduce:transition-none',
          sort === 'ascending' && 'rotate-180',
        )}
      >
        <IconPlaceholder
          lucide='ArrowDownIcon'
          tabler='IconArrowDown'
          hugeicons='ArrowDown02Icon'
          phosphor='ArrowDownIcon'
          remixicon='RiArrowDownLine'
          aria-hidden
        />
      </span>
      {sortIndex !== undefined ? (
        <span className='text-[0.625rem] leading-none tabular-nums'>{sortIndex}</span>
      ) : null}
    </span>
  )
  return (
    // In a column narrowed below it, the label truncates, and shows whole in a tooltip.
    <CutTooltip
      render={
        <Button
          variant='faint'
          size='xs'
          data-table-sort=''
          data-sorted={sorted ? '' : undefined}
          tabIndex={tabIndex}
          // Its sides' padding and border sit outside the column, so the label lines up with the cells.
          className={cn(
            tableSortOverhangClassName,
            'group/sort -mx-(--table-sort-overhang) max-w-none data-sorted:text-foreground',
            // In a column narrowed below its label, the label truncates.
            'group-data-resizable/table:max-w-[calc(100%+var(--table-sort-overhang)*2)]',
          )}
          onClick={(event) => onSort({ shiftKey: event.shiftKey })}
        >
          {numeric ? arrow : null}
          {/* Says what a press does, and names it apart from a filter on the same column. The
              space stays inside, since the Button sets each child apart by its gap. */}
          <span className='sr-only'>Sort by </span>
          {children}
          {/* `aria-sort` names only the column sorted first; a later one says its place itself. */}
          {sortIndex !== undefined && sortIndex > 1 && sorted ? (
            <span className='sr-only'>
              , sorted {sort}, {sortIndex} in the order
            </span>
          ) : null}
          {numeric ? null : arrow}
        </Button>
      }
    />
  )
}

/** `numeric` lines the column up at its end edge in figures of one width. */
function TableCell({
  className,
  numeric = false,
  quiet = false,
  sticky,
  changed,
  children,
  ...props
}: ComponentProps<'td'> & {
  numeric?: boolean
  /** Steps back in the muted text colour, for a value read after the row's own, such as a figure before. */
  quiet?: boolean
  /** Keeps the cell in view at the table's start or end edge as the rest scrolls, with its head. */
  sticky?: 'start' | 'end'
  /**
   * How the cell differs from the last save, in a form with a Save bar: more
   * turned on, fewer, or as many but others. A tint and a sign mark it; say
   * so in words too, such as with `aria-describedby`.
   */
  changed?: 'on' | 'off' | 'other'
}) {
  return (
    <td
      data-slot='table-cell'
      data-sticky={sticky}
      data-changed={changed}
      className={cn(
        cellClassName,
        numeric && 'text-end tabular-nums',
        quiet && 'text-muted-foreground',
        sticky && stickyClassName[sticky],
        changed && !sticky && 'relative',
        changedClassName,
        className,
      )}
      {...props}
    >
      {children}
      {changed ? (
        <span aria-hidden data-table-changed='' className={changedSignClassName[changed]}>
          {changedSign[changed]}
        </span>
      ) : null}
    </td>
  )
}

const changedClassName =
  'data-[changed=on]:bg-success/10 dark:data-[changed=on]:bg-success/20 data-[changed=off]:bg-destructive/10 dark:data-[changed=off]:bg-destructive/20 data-[changed=other]:bg-muted-foreground/15'

const changedSign = { on: '+', off: '\u2212', other: '\u00b1' } as const

const changedSignClassName = {
  on: 'pointer-events-none absolute end-1 top-0.5 text-xs leading-none font-medium text-success-foreground',
  off: 'pointer-events-none absolute end-1 top-0.5 text-xs leading-none font-medium text-destructive',
  other:
    'pointer-events-none absolute end-1 top-0.5 text-xs leading-none font-medium text-muted-foreground',
} as const

function TableCaption({ className, children, ...props }: ComponentProps<'caption'>) {
  const id = useId()
  return (
    <caption
      id={id}
      data-slot='table-caption'
      className={cn(
        'bg-inherit transition-[translate] duration-(--motion-layout-duration) ease-(--motion-layout-easing) motion-reduce:transition-none data-[flow=start]:transition-none text-muted-foreground pt-(--surface-gap) pb-(--table-edge) group-data-[frame=none]/table:pb-0 text-start text-sm',
        className,
      )}
      {...props}
    >
      {/* Held to the box's visible width, so it wraps in view in a table that scrolls sideways;
          until that is measured, the container around the table stands in for it. */}
      <div className='sticky start-0 max-w-(--scroller-width,min(100%,100cqw)) px-(--table-edge)'>
        {children}
      </div>
    </caption>
  )
}

/**
 * A row across every column for what shows when the table has no rows,
 * such as an `Empty` with `show`: while that shows nothing, the row takes
 * no room and isn't read.
 */
function TableEmpty({
  className,
  colSpan,
  show,
  children,
  ...props
}: Omit<ComponentProps<'tr'>, 'children'> & {
  /** How many columns the table has. */
  colSpan: number
  /** Whether it shows: give its `Empty` the same. Hidden, the row isn't read as one. */
  show: boolean
  children: ComponentProps<'td'>['children']
}) {
  return (
    <tr
      data-slot='table-empty'
      aria-hidden={show ? undefined : true}
      className={className}
      {...props}
    >
      {/* What it holds waits for the rows it replaces to leave. */}
      <td colSpan={colSpan} className='p-0 [--empty-wait:1]'>
        {/* Held to the box's visible width, so it shows in the middle of what is in view;
            until that is measured, the container around the table stands in for it. */}
        <div className='sticky start-0 flex w-(--scroller-width,min(100%,100cqw)) max-w-full'>
          {children}
        </div>
      </td>
    </tr>
  )
}

/**
 * The button that expands a row, to show its sub-rows or a `TableDetail`
 * under it: its chevron turns to point down while it is open. `depth`
 * indents it, for a sub-row; one that can't expand keeps its room, so the
 * text beside it lines up.
 */
function TableExpand({
  expanded,
  onExpandedChange,
  expandable = true,
  depth = 0,
  className,
  ...props
}: Omit<ComponentProps<'button'>, 'className' | 'onClick'> & {
  className?: string
  /** How deep the row is, from 0: each step indents it by `--table-indent`. */
  depth?: number
} & (
    | {
        expanded: boolean
        onExpandedChange: (expanded: boolean) => void
        /** Whether the row has anything to show: one without keeps an empty space. */
        expandable?: boolean
        /** Names the row it opens, such as “Show the items of KN-1090”. */
        'aria-label': string
      }
    | {
        expanded?: undefined
        onExpandedChange?: undefined
        /** A row with nothing to show keeps the button's space, so its label lines up. */
        expandable: false
        'aria-label'?: undefined
      }
  )) {
  const indent = {
    marginInlineStart: `calc(var(--table-indent, 1.25rem) * ${depth})`,
  }
  if (!expandable) {
    return (
      <span
        aria-hidden
        data-table-expand=''
        style={indent}
        className={cn('inline-block size-(--control-height-xs) align-middle', className)}
      />
    )
  }
  return (
    <Button
      variant='faint'
      size='icon-xs'
      data-table-expand=''
      aria-expanded={expanded}
      style={indent}
      className={cn('align-middle', className)}
      onClick={() => onExpandedChange?.(!expanded)}
      {...props}
    >
      <CollapsibleIndicator open={expanded} />
    </Button>
  )
}

/**
 * A row across every column under the row it belongs to, for what that row
 * opens: its items, a note, a form. It comes and goes as a row does, and the
 * rows below glide to make room.
 */
function TableDetail({
  className,
  colSpan,
  children,
  ...props
}: Omit<ComponentProps<'tr'>, 'children'> & {
  /** How many columns the table has. */
  colSpan: number
  children: ReactNode
}) {
  return (
    <tr
      data-slot='table-detail'
      className={cn(flowItemClassName, 'bg-inherit', className)}
      {...props}
    >
      <td colSpan={colSpan} className='p-0'>
        {/* Held to the box's visible width, so it stays in view in a table that scrolls sideways;
            until that is measured, the container around the table stands in for it, so the
            first paint lays it out as wide as it will be. */}
        <div className='sticky start-0 w-(--scroller-width,min(100%,100cqw)) max-w-full px-(--table-edge) py-(--surface-gap)'>
          {children}
        </div>
      </td>
    </tr>
  )
}

/** How wide each column's placeholder is, in turn, so the rows look like text of different lengths. */
const SKELETON_WIDTHS = ['w-24', 'w-32', 'w-16', 'w-20', 'w-28']

/**
 * Rows that stand in for the first rows while they load, in the body: when
 * the rows arrive they take the placeholders' place. Hidden from screen
 * readers, which hear that the table is busy.
 */
function TableSkeleton({
  columns,
  rows = 5,
  className,
}: {
  /**
   * How many columns the table has, or each column's cell class, for columns
   * that show only at some widths, so a placeholder hides with its column.
   */
  columns: number | readonly string[]
  /** How many rows stand in. */
  rows?: number
  className?: string
}) {
  const cells = typeof columns === 'number' ? Array<string>(columns).fill('') : columns
  return Array.from({ length: rows }, (_, row) => (
    <tr
      key={row}
      aria-hidden
      data-slot='table-skeleton'
      // When the rows arrive, the copies of these fade where they were, as a row that leaves does.
      className={cn(
        'data-leaving:opacity-0 data-leaving:[transition:opacity_var(--motion-exit-duration)_var(--motion-exit-easing)]',
        className,
      )}
    >
      {cells.map((cell, column) => (
        <td key={column} className={cn(cellClassName, cell)}>
          <SkeletonText
            className={SKELETON_WIDTHS[(row + column * 2) % SKELETON_WIDTHS.length]}
          />
        </td>
      ))}
    </tr>
  ))
}

/** How many body rows tall a table with `visibleRows` stands: half the next shows, so it reads as one that scrolls. */
function visibleRowsOf(rows: number) {
  return Math.max(0, rows) + 0.5
}

export {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableDetail,
  TableEmpty,
  TableExpand,
  TableFooter,
  TableHead,
  TableHeader,
  TableResizeHandle,
  TableRow,
  TableSkeleton,
  TableSortButton,
  tableSortOverhangClassName,
  clearOfPinned,
  visibleRowsOf,
}
