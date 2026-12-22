import {
  type ChartRange,
  isWhole,
  nearestRows,
  periodOf,
  type RangeStop,
  rangeOfRows,
  rangeRows,
  type RowEdges,
  type RowSpan,
  type ViewSpan,
  viewOf,
} from '@/registry/lib/chart-range'
import { readTime } from '@/registry/lib/dates'
import {
  type ChangeDetails,
  type CommitDetails,
  createChange,
  createCommit,
  createResize,
  createRovingFocus,
  definePrimitive,
  isRTL,
  live,
  type ResizeDraft,
  type ResizeHandle,
} from '@ui-sdk/core'

/*
 * A strip that holds a whole period with a window on it, built on ui-sdk's
 * `createResize` with one box, the window, in fractions of the strip: a
 * pointer drags either end or the window itself, a press on the empty strip
 * brings the window there, and a press on a name under the strip shows what
 * it names. Both ends and the window are sliders, whose keys move by whole
 * rows. While a pointer drags, `onSpanChange` hears every move, between rows
 * too; a key, a press or an agent changes the range at once. An agent sets
 * it with `setRange` and `showAll`.
 */

/** What of the window a slider moves: either end, or all of it. */
type RangePart = 'start' | 'end' | 'window'

/** Why the range changed: a drag, a key, a press on the strip or on a name, a double press, or code and agents. */
type RangeBrushReason =
  | 'drag'
  | 'step-key'
  | 'track-press'
  | 'item-press'
  | 'handle-reset'
  | 'imperative'

/** Page Up and Page Down go this share of the period. */
const PAGE_SHARE = 0.1

/** The one box this resizes. */
const WINDOW = 'window'

/**
 * Where a key takes a part of the window on `rows` of `count` rows, at least
 * `least` of them in it: the arrows a row, Page Up and Page Down a tenth of
 * the period, Home and End as far as the part goes. The window keeps its
 * length. Null for a key it doesn't handle.
 */
function keyedRows(
  part: RangePart,
  key: string,
  rows: RowSpan,
  { count, least, rtl = false }: { count: number; least: number; rtl?: boolean },
): RowSpan | null {
  const side = rtl ? -1 : 1
  const page = Math.max(1, Math.round(count * PAGE_SHARE))
  const steps: Record<string, number> = {
    ArrowRight: side,
    ArrowLeft: -side,
    ArrowUp: 1,
    ArrowDown: -1,
    PageUp: page,
    PageDown: -page,
    Home: -count,
    End: count,
  }
  const by = steps[key]
  if (by === undefined) return null
  const { first, last } = rows
  const end = count - 1
  if (part === 'start') {
    return { first: within(first + by, 0, last - least + 1), last }
  }
  if (part === 'end') return { first, last: within(last + by, first + least - 1, end) }
  const moved = within(by, -first, end - last)
  return { first: first + moved, last: last + moved }
}

function within(value: number, low: number, high: number) {
  return Math.min(Math.max(value, low), high)
}

/** `span` moved so its middle is at `place`, as near as the period's ends let it. */
function centredSpan({ start, end }: ViewSpan, place: number): ViewSpan {
  const length = end - start
  const from = within(place - length / 2, 0, 1 - length)
  return { start: from, end: from + length }
}

/** How short a drag of `part` can make `span`: the end that stays put keeps its row, with `least` rows up to it. */
function shortestDrag(
  part: RangePart,
  span: ViewSpan,
  edges: RowEdges,
  least: number,
): number {
  if (part === 'window' || edges.starts.length === 0) return 0
  const { first, last } = nearestRows(span, edges, least)
  const length =
    part === 'start'
      ? span.end - edges.starts[Math.max(0, last - least + 1)]!
      : edges.ends[Math.min(edges.ends.length - 1, first + least - 1)]! - span.start
  return Math.max(0, length)
}

/** Why a drag that changed nothing ended: ui-sdk reports Escape with the drag's last move, and any other end with its own event. */
function endOfDrag(event: Event | undefined) {
  return event?.type === 'pointermove'
    ? { reason: 'escape-key' as const }
    : { reason: 'drag' as const, event }
}

interface RangeBrushOptions {
  /** Every row of the period, in order. */
  stops?: readonly RangeStop[]
  /** Where a range that begins or ends at each row cuts the period. */
  edges?: RowEdges
  /** The fewest rows a range takes in. */
  least?: number
  /** The rows in view, by their stops' names; null is the whole period. */
  range?: ChartRange
  /** A key, a press or an agent asked for a range. */
  onRangeChange?: (range: ChartRange, details: ChangeDetails<RangeBrushReason>) => void
  /** A drag, a press or a key ended. */
  onRangeCommit?: (range: ChartRange, details: CommitDetails<RangeBrushReason>) => void
  /** Each move of a drag, as fractions of the period from the reading start, then null as it ends; before that, the span it began on when it is called off. */
  onSpanChange?: (span: ViewSpan | null, details: ChangeDetails) => void
  /** The rows as a person reads them, such as "1 Oct to 14 Nov 2026"; one row alone for either end. */
  words?: (rows: RowSpan) => string
  /** The range and the stretch shown now, where they can be ahead of `range`; `range` and its rows' own when left out. */
  now?: () => { range: ChartRange; span: ViewSpan }
}

const NO_STOPS: readonly RangeStop[] = []
const NO_EDGES: RowEdges = { starts: [], ends: [] }

const rangeBrush = definePrimitive({
  name: 'range-brush',
  options: {
    stops: 'value',
    edges: 'value',
    least: 'number',
    range: 'value',
    onRangeChange: 'callback',
    onRangeCommit: 'callback',
    onSpanChange: 'callback',
    words: 'action',
    now: 'action',
  },
  controlled: ['range'],
  commits: ['range'],
  state: (options: RangeBrushOptions) => ({
    range: options.range ?? null,
    span: null as ViewSpan | null,
    draft: null as ResizeDraft | null,
    focused: null as string | null,
  }),
  sync: (options) => ({ range: options.range ?? null }),
  api: (context) => {
    const { options, store } = context
    const change = createChange(context)
    const commit = createCommit(context)
    const stops = () => options().stops ?? NO_STOPS
    const edges = () => options().edges ?? NO_EDGES
    const least = () => options().least ?? 1
    const rowsOf = (range: ChartRange): RowSpan =>
      rangeRows(range, stops(), least()) ?? { first: 0, last: stops().length - 1 }
    const spanOf = (range: ChartRange): ViewSpan => {
      const { start, end } = viewOf(rangeRows(range, stops(), least()), edges())
      return { start, end }
    }
    const wordsOf = (rows: RowSpan) => {
      if (stops().length === 0) return ''
      return (
        options().words?.(rows) ??
        `${stops()[rows.first]?.name} to ${stops()[rows.last]?.name}`
      )
    }
    const now = () => {
      const { range } = store.get()
      return options().now?.() ?? { range, span: spanOf(range) }
    }
    const isFixed = () => stops().length <= least()
    const strip = () => context.element('strip')
    // Read as each press and key begins, never while a drag draws: it makes the browser restyle the page.
    let rtl = false
    const readDirection = () => {
      const el = strip()
      rtl = el ? isRTL(el) : false
    }
    // A box is placed from the physical left, and a span from the reading start.
    const flipped = ({ start, end }: ViewSpan): ViewSpan =>
      rtl ? { start: 1 - end, end: 1 - start } : { start, end }
    const spanOfBox = (box: ResizeDraft['box']) =>
      flipped({ start: box.x, end: box.x + box.width })

    /** Asks for a range a key, a press or an agent chose, and commits it. */
    const set = (
      range: ChartRange,
      details: { reason: RangeBrushReason; event?: Event },
    ) => {
      if (isFixed()) return false
      if (!change('range', range, details)) return false
      commit('range', range, details)
      return true
    }
    const setRows = (
      rows: RowSpan,
      details: { reason: RangeBrushReason; event?: Event },
    ) => {
      const shown = rowsOf(now().range)
      if (rows.first === shown.first && rows.last === shown.last) return false
      return set(rangeOfRows(rows, stops()), details)
    }

    const pressOn = (part: RangePart) => ({
      part,
      ...now(),
      stops: stops(),
      edges: edges(),
    })
    // What a drag began on, until it has ended: the range follows the drag, and Escape puts this one back.
    let drag: ReturnType<typeof pressOn> | null = null
    let dropped = false
    let isPartPress = false
    const isSamePeriod = () => !drag || periodOf(drag.stops) === periodOf(stops())
    /** The rows a drag has reached, by name when rows came or went since it began. */
    const draggedRows = (span: ViewSpan) => {
      if (!drag || isSamePeriod()) return nearestRows(span, edges(), least())
      return rowsOf(rangeOfRows(nearestRows(span, drag.edges, least()), drag.stops))
    }
    const resize = createResize(context, {
      boxes: (state) => {
        const { start, end } = flipped(drag?.span ?? spanOf(state.range))
        return { [WINDOW]: { x: start, y: 0, width: end - start, height: 0 } }
      },
      draft: 'draft',
      set: (value, details) => {
        dropped = true
        commit('range', rangeOfRows(draggedRows(spanOfBox(value[WINDOW])), stops()), {
          reason: 'drag',
          event: details.event,
        })
        return true
      },
      bounds: () => ({ left: 0, top: 0, right: 1, bottom: 0 }),
      min: () => ({
        width: drag ? shortestDrag(drag.part, drag.span, drag.edges, least()) : 0,
        height: 0,
      }),
      // A drop rounds its box to this step, and the box is a fraction of the strip.
      step: () => 1e-6,
      scale: () => strip()?.getBoundingClientRect().width || 1,
      // Shift would keep the ratio of a box with no height.
      aspect: () => 0,
      disabled: isFixed,
      onDraftChange: (draft, { event }) => {
        if (draft) {
          drag ??= pressOn(partOf(draft.handle))
          const span = spanOfBox(draft.box)
          const shown = isSamePeriod()
            ? span
            : spanOf(rangeOfRows(draggedRows(span), stops()))
          change('span', shown, { reason: 'drag', event })
          return
        }
        // A drop commits right after the draft ends; Escape, or a drop where the drag began, doesn't.
        queueMicrotask(() => {
          const from = drag
          const isCanceled = !dropped
          drag = null
          dropped = false
          const details = isCanceled
            ? endOfDrag(event)
            : { reason: 'drag' as const, event }
          if (isCanceled && from) change('span', spanOf(from.range), details)
          change('span', null, details)
        })
      },
      message: ({ box }) => wordsOf(draggedRows(spanOfBox(box))),
    })
    const handleOf = (part: RangePart): ResizeHandle =>
      part === 'window' ? 'move' : (part === 'start') === rtl ? 'e' : 'w'
    const partOf = (handle: ResizeHandle): RangePart =>
      handle === 'move' ? 'window' : (handle === 'e') === rtl ? 'start' : 'end'

    const roving = createRovingFocus(context, {
      slot: 'name',
      key: 'focused',
      orientation: () => 'horizontal',
    })

    /** Shows the rows from one to the other, each by its x as the data writes it: an agent's change. */
    const setRange = (range: ChartRange) => {
      if (stops().length === 0) {
        throw new Error('The chart has no rows to show a range of yet.')
      }
      for (const name of range === null ? [] : [range.from, range.to]) {
        const isKnown =
          stops().some((stop) => stop.name === name) ||
          (stops()[0]?.time != null && readTime(name) !== null)
        if (!isKnown) {
          throw new Error(
            `No row "${name}". The period runs from "${stops()[0]?.name}" to "${stops().at(-1)?.name}": give \`from\` and \`to\` as the data writes them, or null for all of it.`,
          )
        }
      }
      const rows = rowsOf(range)
      const next = rangeOfRows(rows, stops())
      const shown = rowsOf(now().range)
      // Text, not `false`, when there is nothing to do: an agent's step then passes and says so.
      if (rows.first === shown.first && rows.last === shown.last)
        return `Already ${wordsOf(rows)}.`
      return set(next, { reason: 'imperative' })
    }
    return {
      roving,
      setRange,
      /** Shows the whole period. */
      showAll: () => setRange(null),
      /** The rows in view, by the names `setRange` takes, and the period they are part of. */
      period: () => {
        const rows = rowsOf(store.get().range)
        return [
          { value: 'from', label: stops()[rows.first]?.name ?? '' },
          { value: 'to', label: stops()[rows.last]?.name ?? '' },
          { value: 'first', label: stops()[0]?.name ?? '' },
          { value: 'last', label: stops().at(-1)?.name ?? '' },
        ]
      },
      /** A slider's place among the rows, in the rows it can go to, and in words. */
      slider: (range: ChartRange, part: RangePart) => {
        const { first, last } = rowsOf(range)
        const end = Math.max(0, stops().length - 1)
        const bounds = {
          start: { min: 0, max: Math.max(0, last - least() + 1), now: first },
          end: { min: Math.min(end, first + least() - 1), max: end, now: last },
          window: { min: 0, max: Math.max(0, end - (last - first)), now: first },
        }[part]
        return {
          ...bounds,
          text: wordsOf(
            part === 'window' ? { first, last } : { first: bounds.now, last: bounds.now },
          ),
        }
      },
      dragging: (draft: ResizeDraft | null, part: RangePart) =>
        draft !== null && draft.handle === handleOf(part),
      pointerdown: (event: PointerEvent, part: RangePart, el: HTMLElement) => {
        readDirection()
        // A second finger down leaves the drag under way as it is.
        if (store.get().draft === null) drag = pressOn(part)
        resize.pointerdown(event, WINDOW, handleOf(part), el)
      },
      keydown: (event: KeyboardEvent, part: RangePart) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return
        readDirection()
        const rows = rowsOf(now().range)
        const next = keyedRows(part, event.key, rows, {
          count: stops().length,
          least: least(),
          rtl,
        })
        if (!next) return
        event.preventDefault()
        setRows(next, { reason: 'step-key', event })
      },
      /** Notes whether a press began on the window or an end: let go over the empty strip, it is no press on it. */
      beginPress: (isOnPart: boolean) => {
        isPartPress = isOnPart
      },
      /** Brings the window to where the empty strip was pressed, and the focus with it. */
      pressStrip: (event: MouseEvent, el: HTMLElement) => {
        const isStray = isPartPress
        isPartPress = false
        if (isStray) return
        const box = el.getBoundingClientRect()
        const span = spanOf(now().range)
        if (box.width === 0 || isWhole(span)) return
        readDirection()
        const from = (event.clientX - box.left) / box.width
        const next = centredSpan(span, rtl ? 1 - from : from)
        context.element('part', 'window')?.focus({ preventScroll: true })
        setRows(nearestRows(next, edges(), least()), { reason: 'track-press', event })
      },
      pressName: (rows: RowSpan, event?: Event) =>
        setRows(rowsOf(rangeOfRows(rows, stops())), { reason: 'item-press', event }),
      reset: (event: Event) => {
        if (now().range !== null) set(null, { reason: 'handle-reset', event })
      },
    }
  },
  slots: (slot) => ({
    root: slot({ role: 'group' }),
    // The strip: a press on it beside the window brings the window there, a double press shows it all.
    strip: slot({
      on: {
        pointerdown: (event, { api, el }) => api.beginPress(event.target !== el),
        click: (event, { api, el }) => {
          if (el && event.target === el) api.pressStrip(event as MouseEvent, el)
        },
        dblclick: (event, { api }) => api.reset(event),
      },
    }),
    part: slot<{ value: RangePart }>({
      role: 'slider',
      focus: 'tab-stop',
      props: { value: 'string' },
      keys: [
        'ArrowLeft',
        'ArrowRight',
        'ArrowUp',
        'ArrowDown',
        'PageUp',
        'PageDown',
        'Home',
        'End',
      ],
      attrs: (state, { api, props }) => {
        const { min, max, now, text } = api.slider(state.range, props.value)
        return {
          tabindex: '0',
          'aria-orientation': 'horizontal',
          'aria-valuemin': String(min),
          'aria-valuemax': String(max),
          'aria-valuenow': String(now),
          'aria-valuetext': text,
          'aria-disabled': min === max ? 'true' : undefined,
        }
      },
      live: live((state, { api, props }) => ({
        'data-dragging': api.dragging(state.draft, props.value) ? '' : undefined,
      })),
      on: {
        pointerdown: (event, { api, el, props }) => {
          if (el) api.pointerdown(event as PointerEvent, props.value, el)
        },
        keydown: (event, { api, props }) =>
          api.keydown(event as KeyboardEvent, props.value),
      },
    }),
    names: slot({
      role: 'toolbar',
      keys: { none: 'Focus stays on a name, whose keydown handles them.' },
    }),
    name: slot<{ value: string; first: number; last: number }>({
      role: 'button',
      focus: 'roving',
      props: { value: 'string', first: 'number', last: 'number' },
      attrs: (state, part) => ({
        tabindex: part.api.roving.tabIndex(state, part),
      }),
      press: ({ api, props }, event) => {
        api.pressName({ first: props.first, last: props.last }, event)
      },
      on: {
        keydown: (event, { api, el }) => {
          if (el) api.roving.keydown(event as KeyboardEvent, el)
        },
      },
      bind: (el, part) => part.api.roving.bind(el, part),
    }),
  }),
  agent: { actions: ['setRange', 'showAll'], closed: true, items: (api) => api.period() },
})

export {
  centredSpan,
  keyedRows,
  rangeBrush,
  type RangeBrushOptions,
  type RangeBrushReason,
  type RangePart,
  shortestDrag,
}
