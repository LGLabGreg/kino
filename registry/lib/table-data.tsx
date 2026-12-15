'use client'

import { announce } from '@/registry/lib/announce'
import { useControllable } from '@/registry/lib/controllable'
import {
  daysBetween,
  isISODate,
  tableWeekStart,
  useLocale,
  useToday,
} from '@/registry/lib/dates'
import {
  EMPTY_FILTER,
  type FieldKind,
  type Filter,
  type FilterField,
  type FilterOption,
  type FilterRange,
  type FilterValue,
  isGroup,
  matches,
  type Relative,
  withoutField,
} from '@/registry/lib/filter'
import { clampPage, pageCountOf, pageForSize, pageRange } from '@/registry/lib/pages'
import {
  columnFacetingFeature,
  columnFilteringFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  createExpandedRowModel,
  createFacetedRowModel,
  createFacetedUniqueValues,
  constructFilterFn,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_includesString,
  globalFilteringFeature,
  rowExpandingFeature,
  rowSelectionFeature,
  rowSortingFeature,
  tableFeatures,
  type ExpandedState,
  type RowData,
  type RowSelectionState,
  type Updater,
  useTable,
} from '@tanstack/react-table'
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

/*
 * The data behind a Table: what it sorts, searches, filters, pages, picks
 * and hides, in the browser or on a server. TanStack Table works it out, as
 * a function of state kept here, and the hook hands back plain values for
 * Kino's parts: nothing reads state through TanStack's own objects, which
 * stay the same while the state changes (the React Compiler would keep a
 * part that reads them as it was).
 */

/** What a column sorts, filters and searches by: text, a number, a `yyyy-mm-dd` date or a yes or no. */
export type TableValue = string | number | boolean | null | undefined

export type TableSortDirection = 'ascending' | 'descending'

export interface TableSortBy {
  column: string
  direction: TableSortDirection
}

/** Everything that decides which rows show and how: one object, for the URL, a saved view or a server. */
export interface TableView {
  sort: TableSortBy[]
  search: string
  /** Which rows show: conditions on the columns, by id, joined by and or or. */
  filter: Filter
  /** Counted from 1. */
  page: number
  /** Rows on a page; none for one page of every row. */
  pageSize?: number
  hiddenColumns: string[]
  /** Widths in px of the columns a person has resized, by column id. */
  columnWidths: Record<string, number>
  /** The columns kept in view at the start edge as the rest scroll, by id, in the order they were pinned. */
  pinnedColumns: string[]
}

/** A range a `range` filter offers, with the words its menu and its chip show: values between two, or days counted from today. */
export interface TableRangeOption {
  label: string
  range: FilterRange | Relative
}

export interface TableColumn<Row> {
  id: string
  /** Its header, and its name in a columns menu, a filter and what is read out. */
  label: string
  /** What it sorts, filters and searches by. */
  value?: (row: Row) => TableValue
  /** What its cells show: `value` by default. */
  cell?: (row: Row) => ReactNode
  sortable?: boolean
  /** Whether the search reads it: by default, when its values are text. */
  searchable?: boolean
  /** The menu the toolbar offers for it: `options` picks among its values; `range` keeps the values between two. */
  filter?: 'options' | 'range'
  /** What kind of field a filter sees: `option` with `filter: 'options'`, else worked out from its values. `person` only when set. */
  kind?: FieldKind
  /** The values an `options` filter offers: the distinct values in the rows by default, or the server's, with its counts. */
  options?: readonly FilterOption[]
  /** The ranges a `range` filter offers. */
  ranges?: readonly TableRangeOption[]
  /** Lines it up at its end edge in figures of one width. */
  numeric?: boolean
  /** Its width and how its text wraps, given to its head and cells. */
  className?: string
  /** Whether a columns menu may hide it; true by default. */
  hideable?: boolean
  /** Whether a person may drag its edge to resize it. */
  resizable?: boolean
  /** Whether a columns menu may pin it at the start edge: only with a `width`, which a pinned column takes, so the next one knows where to sit. */
  pinnable?: boolean
  /** Its width in px until it is resized; its laid-out width by default. */
  width?: number
  /** The narrowest a resize takes it, in px: 64 by default. */
  minWidth?: number
  /** The widest a resize takes it, in px: 800 by default. */
  maxWidth?: number
  /** What it writes in a CSV export: `value` by default. */
  csv?: (row: Row) => string | number | boolean | null | undefined
}

/** Every word the hook reads out, for a table in another language. */
export interface TableMessages {
  /** One column of a sort: “Amount, highest first”. */
  sortedBy: (label: string, direction: TableSortDirection, kind: TableValueKind) => string
  /** After a sort, its columns in order: “Sorted by Customer, A to Z, then Amount, highest first”. */
  sorted: (columns: string[]) => string
  /** After a page turn: “Page 2 of 5”. */
  page: (page: number, pageCount: number) => string
  /** After a filter changes or clears, how many rows match: “6 rows”. */
  matched: (count: number) => string
}

/** What kind of values a column holds, which decides the way it sorts first and the words for its order. */
export type TableValueKind = 'text' | 'number' | 'date' | 'boolean'

const ORDER_WORDS: Record<TableValueKind, Record<TableSortDirection, string>> = {
  text: { ascending: 'A to Z', descending: 'Z to A' },
  number: { ascending: 'lowest first', descending: 'highest first' },
  date: { ascending: 'oldest first', descending: 'newest first' },
  boolean: { ascending: 'no first', descending: 'yes first' },
}

const defaultMessages: TableMessages = {
  sortedBy: (label, direction, kind) => `${label}, ${ORDER_WORDS[kind][direction]}`,
  sorted: (columns) => `Sorted by ${columns.join(', then ')}`,
  page: (page, pageCount) => `Page ${page} of ${pageCount}`,
  matched: (count) => `${count} ${count === 1 ? 'row' : 'rows'}`,
}

/** How a `TableHead` sorts its column. */
export interface TableSortProps {
  sort: TableSortDirection | 'none'
  /** Its place in a sort by several columns, from 1; none when it sorts alone or not at all. */
  sortIndex?: number
  /** Shift adds the column to the sort. */
  onSort: (event: { shiftKey: boolean }) => void
}

/** How a `TableExpand` shows its row. */
export interface TableExpandProps {
  depth: number
  expandable: boolean
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
}

/** A resizable `TableHead`'s width, in px, and its change: undefined puts it back. */
export interface TableWidthProps {
  width: number | undefined
  minWidth: number
  maxWidth: number
  onWidthChange: (width: number | undefined) => void
}

/** The props of the `CheckboxGroup` around the table: this page's rows, merged into everything picked. */
export interface TableSelectionProps {
  value: string[]
  allValues: string[]
  onValueChange: (value: string[], details: { event?: Event }) => void
}

/**
 * A rule for which rows show that no column holds, such as a Needs you or a
 * Mine toggle, on top of the search and the filter. Its owner shows its own
 * control for it.
 */
export interface TableRowFilter<Row> {
  /** Whether a row shows. */
  test: (row: Row) => boolean
  /** Turns it off, as the empty state's Reset does. */
  clear: () => void
}

export interface UseTableDataOptions<Row> {
  rows: readonly Row[]
  /** The language its text sorts in. The visitor's own by default. */
  locale?: string
  /** Keep it the same between renders: a constant, or memoised. */
  columns: readonly TableColumn<Row>[]
  /** What tells one row from another, kept across pages, sorts and filters. */
  rowId: (row: Row) => string
  /** `rows` are already sorted, searched, filtered and paged, by a server. */
  manual?: boolean
  /** With `manual`: how many rows match on the server. */
  rowCount?: number
  /** With `manual`: the rows for the view are on their way, so `rows` and `rowCount` are still the last view's. */
  pending?: boolean

  view?: Partial<TableView>
  defaultView?: Partial<TableView>
  onViewChange?: (view: TableView) => void
  sort?: TableSortBy[]
  defaultSort?: TableSortBy[]
  onSortChange?: (sort: TableSortBy[]) => void
  search?: string
  defaultSearch?: string
  onSearchChange?: (search: string) => void
  filter?: Filter
  defaultFilter?: Filter
  onFilterChange?: (filter: Filter) => void
  page?: number
  defaultPage?: number
  onPageChange?: (page: number) => void
  pageSize?: number
  defaultPageSize?: number
  onPageSizeChange?: (pageSize: number) => void
  hiddenColumns?: string[]
  defaultHiddenColumns?: string[]
  onHiddenColumnsChange?: (hidden: string[]) => void
  columnWidths?: Record<string, number>
  defaultColumnWidths?: Record<string, number>
  onColumnWidthsChange?: (widths: Record<string, number>) => void
  pinnedColumns?: string[]
  defaultPinnedColumns?: string[]
  onPinnedColumnsChange?: (pinned: string[]) => void

  /** The ids of the rows picked. */
  selected?: string[]
  defaultSelected?: string[]
  onSelectedChange?: (selected: string[]) => void
  /** With `manual`: every row that matches is picked, beyond the ones loaded. It clears when the view changes. */
  allMatching?: boolean
  defaultAllMatching?: boolean
  onAllMatchingChange?: (allMatching: boolean) => void

  /** A row's own rows, shown under it, indented, once it is expanded. */
  subRows?: (row: Row) => readonly Row[] | undefined
  /** Without `subRows`: which rows open a detail row of their own; every row with `true`. */
  expandable?: boolean | ((row: Row) => boolean)
  /** The ids of the rows expanded. */
  expanded?: string[]
  defaultExpanded?: string[]
  onExpandedChange?: (expanded: string[]) => void

  /**
   * Your own filter on top of the search and the filter, or null while it is
   * off. Keep it the same between renders while what its test reads stays the
   * same: the rows are filtered again whenever it changes. With `manual`, you
   * filter your own rows, and the table only counts it as a filter.
   */
  rowFilter?: TableRowFilter<Row> | null
  /** How long the search waits after the last keystroke, in ms: 0 by default, 300 with `manual`. */
  searchWait?: number
  messages?: Partial<TableMessages>
}

const EMPTY: never[] = []
const EMPTY_WIDTHS: Record<string, number> = {}
const MIN_WIDTH = 64
const MAX_WIDTH = 800
/** The one column TanStack filters by, which runs the whole filter on each row. */
const FILTER_COLUMN = '\u0000filter'

const collators = new Map<string, Intl.Collator>()

/** How `locale` orders text as people read it (“Item 2” before “Item 10”), made once. */
function collatorFor(locale: string): Intl.Collator {
  let collator = collators.get(locale)
  if (!collator) {
    collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
    collators.set(locale, collator)
  }
  return collator
}

/** A row as a sort reads it: its value in a column. */
interface SortedRow {
  getValue: (columnId: string) => unknown
}

/** The table's sort for `locale`: its rows by their values in a column, empty ones placed by `sortUndefined`. */
function sortFnFor(locale: string) {
  return (a: SortedRow, b: SortedRow, columnId: string) =>
    compareValues(
      a.getValue(columnId) as TableValue,
      b.getValue(columnId) as TableValue,
      locale,
    )
}

const features = tableFeatures({
  rowSortingFeature,
  globalFilteringFeature,
  columnFilteringFeature,
  columnFacetingFeature,
  rowSelectionFeature,
  columnVisibilityFeature,
  columnSizingFeature,
  rowExpandingFeature,
  sortedRowModel: createSortedRowModel(),
  expandedRowModel: createExpandedRowModel(),
  filteredRowModel: createFilteredRowModel(),
  facetedRowModel: createFacetedRowModel(),
  facetedUniqueValues: createFacetedUniqueValues(),
  filterFns: {
    includesString: filterFn_includesString,
    // Its value carries the test, which knows today and the columns.
    filter: constructFilterFn({
      filter: (_value: unknown, test: unknown, row: { original: unknown }) =>
        (test as RowTest).test(row.original),
    }),
  },
})

interface RowTest {
  test: (row: unknown) => boolean
}

/** An empty value, which sorts last either way. */
function isEmpty(value: TableValue): value is null | undefined | '' {
  return value === null || value === undefined || value === ''
}

/** What kind of values these are, from the first one that isn't empty. */
function kindOf(values: Iterable<TableValue>): TableValueKind {
  for (const value of values) {
    if (isEmpty(value)) continue
    if (typeof value === 'number') return 'number'
    if (typeof value === 'boolean') return 'boolean'
    return isISODate(value) ? 'date' : 'text'
  }
  return 'text'
}

/** Two values in order: numbers by size, dates by day, text as people read it in `locale` (“Item 2” before “Item 10”), no before yes. */
function compareValues(a: TableValue, b: TableValue, locale = 'en-US'): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b)
  if (isISODate(a) && isISODate(b)) return -daysBetween(a, b)
  return collatorFor(locale).compare(String(a ?? ''), String(b ?? ''))
}

/**
 * Rows as CSV: a header line of `labels`, then a line per row, each field
 * quoted where it holds a comma, a quote or a line break. A text field that
 * starts with `=`, `+`, `-`, `@` or a tab is kept as text with a leading `'`,
 * so a spreadsheet never runs it as a formula.
 */
function csvOf(
  labels: readonly string[],
  rows: readonly (readonly (string | number | boolean | null | undefined)[])[],
): string {
  const field = (value: string | number | boolean | null | undefined) => {
    if (value === null || value === undefined) return ''
    let text = String(value)
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
  }
  return [labels, ...rows].map((line) => line.map(field).join(',')).join('\r\n')
}

/**
 * The columns as a filter sees them: each column with a value is a field,
 * of its `kind`, else `option` with `filter: 'options'`, else the kind of
 * its values; an option or person field offers its `facets`.
 */
function tableFields<Row>(
  columns: readonly TableColumn<Row>[],
  kinds: ReadonlyMap<string, TableValueKind>,
  facets: (id: string) => FilterOption[],
): FilterField[] {
  return columns.flatMap((column) => {
    if (!column.value) return []
    const kind: FieldKind =
      column.kind ??
      (column.filter === 'options' ? 'option' : (kinds.get(column.id) ?? 'text'))
    return [
      {
        id: column.id,
        label: column.label,
        kind,
        ...(kind === 'option' || kind === 'person' ? { options: facets(column.id) } : {}),
      },
    ]
  })
}

/** The items on `page`, counted from 1; all of them when nothing pages them. */
function pageSlice<T>(
  items: readonly T[],
  page: number,
  pageSize: number | undefined,
): T[] {
  if (!pageSize || pageSize <= 0) return [...items]
  return items.slice((page - 1) * pageSize, page * pageSize)
}

/** Everything picked once this page's boxes say `pageValue`: the page's own picks replaced, the rest kept in order. */
function mergePageSelection(
  selected: readonly string[],
  pageIds: readonly string[],
  pageValue: readonly string[],
): string[] {
  const onPage = new Set(pageIds)
  const kept = selected.filter((id) => !onPage.has(id))
  const picked = new Set(pageValue)
  return [...kept, ...pageIds.filter((id) => picked.has(id))]
}

/** A sort with each column once and a known column, so a stale view never breaks the table. */
function cleanSort(
  sort: readonly TableSortBy[],
  known: ReadonlySet<string>,
): TableSortBy[] {
  const seen = new Set<string>()
  return sort.filter(({ column }) => {
    if (!known.has(column) || seen.has(column)) return false
    seen.add(column)
    return true
  })
}

/** Hidden columns that leave at least one shown. */
function cleanHidden(hidden: readonly string[], columns: readonly string[]): string[] {
  const kept = hidden.filter((id) => columns.includes(id))
  return kept.length >= columns.length ? kept.slice(0, columns.length - 1) : kept
}

/** Pinned columns the table has, each once, in the order pinned. */
function cleanPinned(pinned: readonly string[], columns: readonly string[]): string[] {
  const kept = [...new Set(pinned.filter((id) => columns.includes(id)))]
  return kept.length === pinned.length ? (pinned as string[]) : kept
}

/** The view's slices that change which rows show, in a form that only changes when they do. */
function viewKey(view: TableView): string {
  return JSON.stringify([view.sort, view.search, view.filter, view.pageSize])
}

function useTableData<Row extends object>(options: UseTableDataOptions<Row>) {
  const {
    rows: data,
    columns,
    rowId,
    manual = false,
    rowCount: serverCount,
    pending = false,
    searchWait = manual ? 300 : 0,
    subRows,
    expandable = false,
  } = options
  const locale = useLocale(options.locale)
  const messages = { ...defaultMessages, ...options.messages }
  const columnIds = useMemo(() => columns.map((column) => column.id), [columns])
  const known = useMemo(() => new Set(columnIds), [columnIds])

  // The view: the whole of it the caller's, each slice the caller's, or kept here.
  const initialView = (): TableView => {
    const from = options.defaultView ?? {}
    return {
      sort: options.defaultSort ?? from.sort ?? EMPTY,
      search: options.defaultSearch ?? from.search ?? '',
      filter: options.defaultFilter ?? from.filter ?? EMPTY_FILTER,
      page: options.defaultPage ?? from.page ?? 1,
      pageSize: options.defaultPageSize ?? from.pageSize,
      hiddenColumns: options.defaultHiddenColumns ?? from.hiddenColumns ?? EMPTY,
      columnWidths: options.defaultColumnWidths ?? from.columnWidths ?? EMPTY_WIDTHS,
      pinnedColumns: options.defaultPinnedColumns ?? from.pinnedColumns ?? EMPTY,
    }
  }
  const [ownView, setOwnView] = useState(initialView)
  const given = options.view
  const view: TableView = {
    sort: cleanSort(options.sort ?? given?.sort ?? ownView.sort, known),
    search: options.search ?? given?.search ?? ownView.search,
    filter: options.filter ?? given?.filter ?? ownView.filter,
    page: options.page ?? given?.page ?? ownView.page,
    pageSize:
      options.pageSize ??
      (given && 'pageSize' in given ? given.pageSize : ownView.pageSize),
    hiddenColumns: cleanHidden(
      options.hiddenColumns ?? given?.hiddenColumns ?? ownView.hiddenColumns,
      columnIds,
    ),
    columnWidths: options.columnWidths ?? given?.columnWidths ?? ownView.columnWidths,
    pinnedColumns: cleanPinned(
      options.pinnedColumns ?? given?.pinnedColumns ?? ownView.pinnedColumns,
      columnIds,
    ),
  }

  const [expanded, setExpanded] = useControllable(
    options.expanded,
    options.defaultExpanded ?? EMPTY,
    options.onExpandedChange,
  )
  const [selected, setSelected] = useControllable(
    options.selected,
    options.defaultSelected ?? EMPTY,
    options.onSelectedChange,
  )
  const [allMatchingGiven, setAllMatchingFlag] = useControllable(
    options.allMatching,
    options.defaultAllMatching ?? false,
    options.onAllMatchingChange,
  )
  // Every row that matched is no longer every row that matches once the view
  // changes, from here or from the app: the flag holds for the view it was set in.
  const [allMatchingFor, setAllMatchingFor] = useState<string | null>(null)
  const allMatchingFlag =
    allMatchingGiven && (allMatchingFor === null || allMatchingFor === viewKey(view))
  useEffect(() => {
    if (allMatchingGiven && !allMatchingFlag) setAllMatchingFlag(false)
  })

  // A change made since the last render, so a second one in the same event, such as a pager's
  // new page after its new page size, builds on it rather than on the view this render saw.
  const changedRef = useRef<TableView | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  useLayoutEffect(() => {
    changedRef.current = null
  })

  /** One change to the view, told once to each listener, so a server fetches once. */
  const changeView = (patch: Partial<TableView>) => {
    const was = changedRef.current ?? view
    const next: TableView = { ...was, ...patch }
    changedRef.current = next
    // The caller's slices win where given; the rest are kept here.
    setOwnView(next)
    const told: [keyof TableView, ((value: never) => void) | undefined][] = [
      ['sort', options.onSortChange],
      ['search', options.onSearchChange],
      ['filter', options.onFilterChange],
      ['page', options.onPageChange],
      ['pageSize', options.onPageSizeChange],
      ['hiddenColumns', options.onHiddenColumnsChange],
      ['columnWidths', options.onColumnWidthsChange],
      ['pinnedColumns', options.onPinnedColumnsChange],
    ]
    for (const [key, onChange] of told) {
      if (key in patch && !Object.is(patch[key], was[key])) onChange?.(next[key] as never)
    }
    options.onViewChange?.(next)
    // Every row that matched is no longer every row that matches.
    if (allMatchingFlag && viewKey(next) !== viewKey(was)) setAllMatchingFlag(false)
  }

  // The search the field shows, ahead of the one the rows follow while it waits.
  const [draft, setDraft] = useState({ text: view.search, from: view.search })
  if (draft.from !== view.search) setDraft({ text: view.search, from: view.search })
  const pendingSearch = useRef<ReturnType<typeof setTimeout>>(undefined)
  const changeViewRef = useRef(changeView)
  useEffect(() => {
    changeViewRef.current = changeView
  })
  useEffect(() => () => clearTimeout(pendingSearch.current), [])

  const filter = view.filter
  const rowFilter = options.rowFilter ?? null
  const rowFiltered = rowFilter !== null
  const filterActive = filter.items.length > 0 || rowFiltered
  const today = useToday()
  const weekStart = tableWeekStart(locale)

  // What kind of values each column holds, from the first rows: one string,
  // so the columns are rebuilt only when a kind changes, not with every row.
  const kindList = columns
    .map((column) => {
      const value = column.value
      return value ? kindOf(data.slice(0, 20).map((row) => value(row))) : 'text'
    })
    .join(' ')
  const columnDefs = useMemo(() => {
    const listed = kindList.split(' ') as TableValueKind[]
    const kinds = new Map(
      columns.map((column, index) => [column.id, listed[index] ?? 'text']),
    )
    return {
      kinds,
      defs: [
        ...columns.map((column) => {
          const kind = kinds.get(column.id) ?? 'text'
          const value = column.value
          return {
            id: column.id,
            header: column.label,
            // Empty values are undefined to the table, so they sort last either way.
            accessorFn: value
              ? (row: Row) => {
                  const got = value(row)
                  return isEmpty(got) ? undefined : got
                }
              : () => undefined,
            enableSorting: Boolean(column.sortable && value),
            sortFn: sortFnFor(locale),
            sortUndefined: 'last' as const,
            // Numbers, dates and yes or no start from the top; text starts at A.
            sortDescFirst: kind !== 'text',
            enableGlobalFilter: column.searchable ?? kind === 'text',
            enableColumnFilter: false,
            enableHiding: column.hideable ?? true,
            size: column.width,
            minSize: column.minWidth ?? MIN_WIDTH,
            maxSize: column.maxWidth ?? MAX_WIDTH,
          }
        }),
        {
          id: FILTER_COLUMN,
          accessorFn: () => undefined,
          enableSorting: false,
          enableGlobalFilter: false,
          enableColumnFilter: true,
          filterFn: 'filter' as const,
          enableHiding: false,
        },
      ],
    }
  }, [columns, kindList, locale])
  // A row's value in each column, as the filter reads it.
  const readers = useMemo(
    () => new Map(columns.map((column) => [column.id, column.value])),
    [columns],
  )
  /** A row matching `on`, and the owner's row filter while it is on. */
  const testFor = useCallback(
    (on: Filter): RowTest => {
      const reader =
        (row: Row) =>
        (field: string): FilterValue => {
          const got = readers.get(field)?.(row)
          return isEmpty(got) ? undefined : got
        }
      return {
        test: (row) =>
          (on.items.length === 0 ||
            matches(on, reader(row as Row), { today, weekStart, locale })) &&
          (rowFilter === null || rowFilter.test(row as Row)),
      }
    },
    [readers, rowFilter, today, weekStart, locale],
  )
  // A new value only when what it tests changes, since TanStack filters the rows again on each new one.
  const columnFilters = useMemo(
    () => (filterActive ? [{ id: FILTER_COLUMN, value: testFor(filter) }] : []),
    [filterActive, filter, testFor],
  )

  const pageSize = view.pageSize && view.pageSize > 0 ? view.pageSize : undefined
  const table = useTable({
    features,
    data: data as unknown as RowData[],
    columns: columnDefs.defs,
    getRowId: (row: RowData) => rowId(row as Row),
    manualSorting: manual,
    manualFiltering: manual,
    // Rows that change never close the ones open; ids whose rows are gone simply match none.
    autoResetExpanded: false,
    getSubRows: subRows
      ? (row: RowData) => subRows(row as Row) as RowData[] | undefined
      : undefined,
    getRowCanExpand: subRows
      ? undefined
      : (row: { original: RowData }) =>
          typeof expandable === 'function'
            ? expandable(row.original as Row)
            : Boolean(expandable),
    // A page counts the rows it shows, sub-rows too, and a sub-row that
    // matches keeps its parent.
    filterFromLeafRows: Boolean(subRows),
    enableSortingRemoval: false,
    enableMultiRemove: false,
    isMultiSortEvent: (event: unknown) =>
      Boolean((event as { shiftKey?: boolean })?.shiftKey),
    isRowRangeSelectionEvent: (event: unknown) =>
      Boolean((event as { shiftKey?: boolean })?.shiftKey),
    getColumnCanGlobalFilter: () => true,
    globalFilterFn: 'includesString',
    state: {
      sorting: view.sort.map(({ column, direction }) => ({
        id: column,
        desc: direction === 'descending',
      })),
      globalFilter: view.search,
      columnFilters,
      rowSelection: Object.fromEntries(selected.map((id) => [id, true as const])),
      columnVisibility: Object.fromEntries(view.hiddenColumns.map((id) => [id, false])),
      expanded: Object.fromEntries(expanded.map((id) => [id, true])) as ExpandedState,
      columnSizing: view.columnWidths,
    },
    onSortingChange: (updater: Updater<{ id: string; desc: boolean }[]>) => {
      const sorting = resolve(
        updater,
        view.sort.map(({ column, direction }) => ({
          id: column,
          desc: direction === 'descending',
        })),
      )
      setSort(
        sorting.map(({ id, desc }) => ({
          column: id,
          direction: desc ? 'descending' : 'ascending',
        })),
      )
    },
    onExpandedChange: (updater: Updater<ExpandedState>) => {
      const now = Object.fromEntries(expanded.map((id) => [id, true]))
      const next = resolve<ExpandedState>(updater, now)
      // `true` is TanStack's word for every row: the ids of every row that can expand.
      setExpanded(
        next === true
          ? table
              .getCoreRowModel()
              .flatRows.filter((row) => row.getCanExpand())
              .map((row) => row.id)
          : Object.keys(next).filter((id) => next[id]),
      )
    },
    onRowSelectionChange: (updater: Updater<RowSelectionState>) => {
      const next = resolve<RowSelectionState>(
        updater,
        Object.fromEntries(selected.map((id) => [id, true as const])),
      )
      setSelected(Object.keys(next).filter((id) => next[id]))
    },
  })

  // What shows: in the browser, worked out here; from a server, as given.
  // Sorted, searched and filtered by TanStack; a page is a slice of what matches.
  // A page holds whole rows: each one's sub-rows, once it is expanded, follow it there.
  const topRows = table.getPreExpandedRowModel().rows
  const matchingRows = table.getPreExpandedRowModel().flatRows
  const rowCount = manual ? (serverCount ?? data.length) : topRows.length
  const pageCount = pageCountOf(rowCount, pageSize)
  const page = clampPage(view.page, pageCount)
  // While the search or a filter narrows the rows, a row whose sub-rows match opens to show them.
  const narrowed = view.search !== '' || filterActive
  // Rows a person closed while this search held them open stay closed until the search changes.
  const narrowKey = narrowed ? JSON.stringify([view.search, filter, rowFiltered]) : ''
  const [closed, setClosed] = useState<{ key: string; ids: readonly string[] }>({
    key: '',
    ids: EMPTY,
  })
  const closedIds = closed.key === narrowKey ? closed.ids : EMPTY
  const opened = (row: {
    id: string
    getIsExpanded: () => boolean
    subRows: readonly unknown[]
  }) =>
    row.getIsExpanded() ||
    (narrowed &&
      Boolean(subRows) &&
      row.subRows.length > 0 &&
      !closedIds.includes(row.id))
  const pageRows = withExpanded(
    manual ? topRows : pageSlice(topRows, page, pageSize),
    opened,
  )
  const rows = pageRows.map((row) => row.original as Row)
  const rowIds = pageRows.map((row) => row.id)
  const allIds = manual ? rowIds : table.getCoreRowModel().flatRows.map((row) => row.id)
  // Every row that matches, counted as `rowCount` counts them: top-level rows.
  const matchingIds = manual ? rowIds : topRows.map((row) => row.id)

  // In the browser, a pick whose row has gone isn't one.
  const knownIds = new Set(allIds)
  const picked = manual ? selected : selected.filter((id) => knownIds.has(id))
  const pickedSet = new Set(picked)
  const matchingSet = new Set(matchingRows.map((row) => row.id))
  const allMatching = manual
    ? allMatchingFlag
    : matchingIds.length > 0 && matchingIds.every((id) => pickedSet.has(id))
  const isSelected = (id: string) => (manual && allMatchingFlag) || pickedSet.has(id)
  const pageSelected = rowIds.length > 0 && rowIds.every(isSelected)

  const rowsById = new Map(pageRows.map((row) => [row.id, row]))
  // Pinned columns come first, in the order pinned, then the rest in theirs.
  const pinnedShown = view.pinnedColumns.filter((id) => !view.hiddenColumns.includes(id))
  const shownColumns = [
    ...pinnedShown.flatMap((id) => columns.filter((column) => column.id === id)),
    ...columns.filter(
      (column) =>
        !view.hiddenColumns.includes(column.id) &&
        !view.pinnedColumns.includes(column.id),
    ),
  ]
  const sortIndex = new Map(view.sort.map(({ column }, index) => [column, index]))

  const setSort = (sort: TableSortBy[]) => {
    const next = cleanSort(sort, known)
    changeView({ sort: next })
    const said = next.flatMap(({ column: id, direction }) => {
      const column = columns.find((each) => each.id === id)
      return column
        ? [messages.sortedBy(column.label, direction, columnDefs.kinds.get(id) ?? 'text')]
        : []
    })
    if (said.length > 0) announce(messages.sorted(said))
  }

  // After a filter changes or clears, how many rows match is read out once
  // they are shown: at once in the browser, once the next rows arrive from a
  // server. The Search field reads out its own count while it holds text.
  const [counting, setCounting] = useState<{ from: readonly Row[] } | null>(null)
  // The owner's row filter turning on or off is a filter change too.
  const [rowFilteredWas, setRowFilteredWas] = useState(rowFiltered)
  if (rowFilteredWas !== rowFiltered) {
    setRowFilteredWas(rowFiltered)
    setCounting({ from: data })
  }
  if (counting !== null && (!manual || counting.from !== data)) {
    setCounting(null)
    announce(messages.matched(rowCount))
  }

  const sortProps = (id: string): TableSortProps => {
    const at = sortIndex.get(id)
    const by = at === undefined ? undefined : view.sort[at]
    return {
      sort: by?.direction ?? 'none',
      sortIndex: at !== undefined && view.sort.length > 1 ? at + 1 : undefined,
      // TanStack's own toggle: the first press per kind of value, then a flip; Shift adds the column.
      onSort: (event) => table.getColumn(id)?.getToggleSortingHandler()?.(event),
    }
  }

  const setSearch = (search: string) => {
    setDraft({ text: search, from: view.search })
    clearTimeout(pendingSearch.current)
    if (searchWait <= 0) {
      changeView({ search, page: 1 })
      return
    }
    pendingSearch.current = setTimeout(
      () => changeViewRef.current({ search, page: 1 }),
      searchWait,
    )
  }

  // The row filter turning on or off starts from the first page, as a new search or filter does.
  const rowFilteredRef = useRef(rowFiltered)
  useEffect(() => {
    if (rowFilteredRef.current === rowFiltered) return
    rowFilteredRef.current = rowFiltered
    if (view.page !== 1) changeViewRef.current({ page: 1 })
  })

  const setFilter = (next: Filter) => {
    changeView({ filter: next, page: 1 })
    setCounting({ from: data })
  }

  const setPage = (next: number) => {
    // Against the pages there are at the size this event already set, if it set one.
    const sized = changedRef.current?.pageSize
    const count = sized ? pageCountOf(rowCount, sized) : pageCount
    const to = clampPage(next, count)
    // Already there, also when a change earlier in the same event moved it, as a new page size does.
    if (to === (changedRef.current?.page ?? page)) return
    changeView({ page: to })
    announce(messages.page(to, count))
  }

  // The rows the search leaves: TanStack keeps the same model until the rows or the search change.
  const searchedModel = table.getColumn(FILTER_COLUMN)?.getFacetedRowModel()
  // Each column's facets, worked out at most once a render, and only when a menu or `fields` asks.
  const facetCache = new Map<string, FilterOption[]>()
  const facets = (id: string): FilterOption[] => {
    const cached = facetCache.get(id)
    if (cached) return cached
    const counted = countFacets(id)
    facetCache.set(id, counted)
    return counted
  }
  const countFacets = (id: string): FilterOption[] => {
    const column = columns.find((each) => each.id === id)
    if (!column?.value) return []
    if (manual) return [...(column.options ?? [])]
    // The rows the search and the row filter leave, matching the filter with this column's own conditions left out.
    const rest = withoutField(filter, id)
    const searched = searchedModel?.flatRows ?? EMPTY
    const test = testFor(rest)
    const byValue = new Map<string, number>()
    for (const row of searched) {
      if ((rest.items.length > 0 || rowFiltered) && !test.test(row.original)) continue
      const value = column.value(row.original as Row)
      if (isEmpty(value)) continue
      const key = String(value)
      byValue.set(key, (byValue.get(key) ?? 0) + 1)
    }
    if (column.options) {
      return column.options.map((option) => ({
        ...option,
        count: byValue.get(option.value) ?? 0,
      }))
    }
    // A value picked whose rows are gone stays listed, so the pick can be undone.
    for (const item of filter.items) {
      if (isGroup(item) || item.field !== id || item.op !== 'anyOf') continue
      for (const value of item.value) if (!byValue.has(value)) byValue.set(value, 0)
    }
    return [...byValue.keys()]
      .sort((a, b) => collatorFor(locale).compare(a, b))
      .map((value) => ({ value, label: value, count: byValue.get(value) ?? 0 }))
  }

  // How many rows a filter would leave, the search and the row filter applied: a row whose sub-rows match counts, as the table keeps it.
  type Counted = { original: unknown; subRows: readonly Counted[] }
  const countFor = (on: Filter): number | undefined => {
    if (manual) return undefined
    const rows: readonly Counted[] = searchedModel?.rows ?? EMPTY
    if (on.items.length === 0 && !rowFiltered) return rows.length
    const test = testFor(on)
    const passes = (row: Counted): boolean =>
      test.test(row.original) || (Boolean(subRows) && row.subRows.some(passes))
    return rows.filter(passes).length
  }

  const selection: TableSelectionProps = {
    value: rowIds.filter(isSelected),
    allValues: rowIds,
    onValueChange: (value, details) => {
      const now = rowIds.filter(isSelected)
      const added = value.filter((id) => !now.includes(id))
      const removed = now.filter((id) => !value.includes(id))
      const changed = [...added, ...removed]
      // Every row was picked through the flag: picking from here starts from the loaded rows.
      const base = manual && allMatchingFlag ? rowIds : picked
      if (manual && allMatchingFlag) setAllMatchingFlag(false)
      const shift = Boolean((details.event as MouseEvent | undefined)?.shiftKey)
      const only = changed.length === 1 ? changed[0] : undefined
      const row = only === undefined ? undefined : table.getRow(only, true)
      if (row && !(manual && allMatchingFlag)) {
        // One box: TanStack's own toggle, which picks a range from the last one on Shift.
        row.getToggleSelectedHandler()({
          target: { checked: added.length === 1 },
          shiftKey: shift,
        })
        return
      }
      setSelected(mergePageSelection(base, rowIds, value))
    },
  }

  const setHiddenColumns = (hidden: string[]) =>
    changeView({ hiddenColumns: cleanHidden(hidden, columnIds) })
  const setPinnedColumns = (pinned: string[]) =>
    changeView({ pinnedColumns: cleanPinned(pinned, columnIds) })

  return {
    /** This page's rows, in order. */
    rows,
    rowIds,
    rowId,
    /** How many rows match the search and filters. */
    rowCount,
    /** The rows for the view are on their way: `rows` and `rowCount` are still the last view's. */
    pending,
    /** The columns shown, in order. */
    columns: shownColumns,
    allColumns: columns,
    /** The language its text sorts in, and its filter's words are written in. */
    locale,
    hiddenColumns: view.hiddenColumns,
    setHiddenColumns,
    /** Whether a columns menu may hide this column: never the last one shown. */
    canHide: (id: string) =>
      (columns.find((column) => column.id === id)?.hideable ?? true) &&
      (view.hiddenColumns.includes(id) || shownColumns.length > 1),
    pinnedColumns: view.pinnedColumns,
    setPinnedColumns,
    /** Whether a columns menu may pin this column. */
    // A pinned column needs a width, so the next one knows where to sit.
    canPin: (id: string) => {
      const column = columns.find((each) => each.id === id)
      return column?.pinnable === true && column.width !== undefined
    },
    /** Give it to the toolbar's search, so a key elsewhere, such as Ctrl+F in a grid, can bring focus there. */
    searchRef,
    cell: (row: Row, column: TableColumn<Row>): ReactNode =>
      column.cell ? column.cell(row) : String(column.value?.(row) ?? ''),

    sort: view.sort,
    setSort,
    sortProps,

    /** What the search field shows, which runs ahead of the rows while the search waits. */
    search: draft.text,
    setSearch,
    filter,
    setFilter,
    /** The values a column offers, each with how many rows it would leave. */
    facets,
    /** How many rows `filter` would leave, the search and the row filter applied, or undefined while the rows are filtered elsewhere (`manual`). Only reads. */
    countFor,
    /** The columns as a filter builder sees them, worked out when read. */
    get fields() {
      return tableFields(columns, columnDefs.kinds, facets)
    },
    /** Whether the search, the filter or the row filter leaves rows out. */
    filtered: view.search !== '' || filterActive,
    /** Whether the owner's row filter is on. */
    rowFiltered,
    /** Takes every condition out of the filter, keeping its join and the search. */
    clearFilter: () => {
      changeView({ filter: { join: filter.join, items: [] }, page: 1 })
      setCounting({ from: data })
    },
    /** Clears the search and the filter, and turns the row filter off. */
    reset: () => {
      clearTimeout(pendingSearch.current)
      setDraft({ text: '', from: view.search })
      changeView({ search: '', filter: { join: filter.join, items: [] }, page: 1 })
      setCounting({ from: data })
      rowFilter?.clear()
    },

    page,
    pageCount,
    setPage,
    pageSize,
    /** A new size keeps the first row the page showed. */
    setPageSize: (size: number) =>
      changeView({
        pageSize: size,
        page: pageForSize(page, pageSize ?? rowCount, size),
      }),
    /** “11–20 of 42”. */
    range: pageRange(page, pageSize, rowCount),
    /**
     * Give it to `TableBody` as its `key`: when most rows shown change at
     * once, as a page turns, they swap in place; when most stay, they glide.
     */
    bodyKey: useBodyKey(rowIds),

    selected: manual && allMatchingFlag ? rowIds : picked,
    /** How many rows are picked, counting every match when they all are. */
    selectedCount: manual && allMatchingFlag ? rowCount : picked.length,
    /**
     * How many picked rows the search and filters leave out, in the
     * browser; on a server, which can't tell, undefined.
     */
    selectedHidden: manual
      ? undefined
      : picked.filter((id) => !matchingSet.has(id)).length,
    setSelected: (ids: string[]) => {
      if (manual && allMatchingFlag) setAllMatchingFlag(false)
      setSelected(ids)
    },
    isSelected,
    selection,
    /** Whether every row on this page is picked. */
    pageSelected,
    /** Whether every row that matches is picked, beyond this page. */
    allMatching,
    /** Picks every row that matches: their ids in the browser, the `allMatching` flag on a server. */
    selectAllMatching: () => {
      if (manual) {
        setAllMatchingFor(viewKey(view))
        setAllMatchingFlag(true)
      } else setSelected([...new Set([...picked, ...matchingIds])])
    },
    clearSelection: () => {
      if (allMatchingFlag) setAllMatchingFlag(false)
      setSelected([])
    },

    /** How a row's expand button shows it: its depth, whether it can expand, and whether it is. */
    expandProps: (id: string): TableExpandProps => {
      const row = rowsById.get(id)
      return {
        depth: row?.depth ?? 0,
        expandable: row?.getCanExpand() ?? false,
        expanded: row !== undefined && opened(row),
        onExpandedChange: (open: boolean) => {
          setExpanded(
            open
              ? [...expanded.filter((each) => each !== id), id]
              : expanded.filter((each) => each !== id),
          )
          // Closing one a search opened keeps it closed for this search; opening it again undoes that.
          if (narrowed) {
            setClosed({
              key: narrowKey,
              ids: open ? closedIds.filter((each) => each !== id) : [...closedIds, id],
            })
          }
        },
      }
    },
    isExpanded: (id: string) => {
      const row = rowsById.get(id)
      return row !== undefined && opened(row)
    },
    /** The row a sub-row sits under, for a screen reader to hear what it belongs to. */
    parentOf: (id: string): Row | undefined =>
      rowsById.get(id)?.getParentRow()?.original as Row | undefined,
    expanded,
    setExpanded,

    /** A resizable column's width and its change, for its `TableHead`; nothing for one that isn't. */
    widthProps: (id: string): TableWidthProps | Record<string, never> => {
      const column = columns.find((each) => each.id === id)
      if (!column?.resizable) return {}
      const sized =
        id in view.columnWidths ? table.getColumn(id)?.getSize() : column.width
      return {
        width: sized,
        minWidth: column.minWidth ?? MIN_WIDTH,
        maxWidth: column.maxWidth ?? MAX_WIDTH,
        onWidthChange: (width: number | undefined) => {
          const next = { ...view.columnWidths }
          // The head has held it between its bounds already.
          if (width === undefined) delete next[id]
          else next[id] = width
          changeView({ columnWidths: next })
        },
      }
    },
    columnWidths: view.columnWidths,

    /**
     * The rows as CSV, in their order, with the shown columns: every row that
     * matches (on a server, the rows loaded), the picked ones, or this page's.
     */
    toCsv: ({
      rows: which = 'matching',
    }: { rows?: 'matching' | 'selected' | 'page' } = {}) => {
      const source =
        which === 'page'
          ? pageRows
          : which === 'selected'
            ? // In the table's order, then the picked rows the search and filters leave out.
              [
                ...matchingRows.filter((row) => isSelected(row.id)),
                ...table
                  .getCoreRowModel()
                  .flatRows.filter(
                    (row) => isSelected(row.id) && !matchingSet.has(row.id),
                  ),
              ]
            : matchingRows
      return csvOf(
        shownColumns.map((column) => column.label),
        source.map((row) =>
          shownColumns.map((column) => {
            const original = row.original as Row
            return column.csv ? column.csv(original) : column.value?.(original)
          }),
        ),
      )
    },

    view: { ...view, page },
  }
}

/**
 * Whether going from the rows shown to the next ones swaps them rather than
 * moving them: when fewer than half stay, as on a page turn or a sort across
 * pages, the rows that leave and the rows that come would fade over each
 * other in the same places.
 */
function swapsRows(from: readonly string[], to: readonly string[]): boolean {
  if (from.length === 0 || to.length === 0) return false
  const kept = new Set(from)
  const shared = to.filter((id) => kept.has(id)).length
  // Against the shorter list, so opening a row's many sub-rows, which keeps every row there was, moves.
  return shared * 2 < Math.min(from.length, to.length)
}

/** A key that changes each time the rows shown swap rather than move. */
function useBodyKey(rowIds: readonly string[]): number {
  const [seen, setSeen] = useState({ ids: rowIds, key: 0 })
  if (seen.ids.join('\u0000') === rowIds.join('\u0000')) return seen.key
  const key = swapsRows(seen.ids, rowIds) ? seen.key + 1 : seen.key
  setSeen({ ids: rowIds, key })
  return key
}

/** Rows with the sub-rows of each expanded one after it, at every depth. */
function withExpanded<T extends { subRows: readonly T[] }>(
  rows: readonly T[],
  open: (row: T) => boolean,
): T[] {
  return rows.flatMap((row) =>
    open(row) && row.subRows.length > 0
      ? [row, ...withExpanded(row.subRows, open)]
      : [row],
  )
}

function resolve<T>(updater: Updater<T>, current: T): T {
  return typeof updater === 'function' ? (updater as (old: T) => T)(current) : updater
}

export type TableData<Row extends object> = ReturnType<typeof useTableData<Row>>

export {
  cleanHidden,
  cleanPinned,
  cleanSort,
  compareValues,
  kindOf,
  mergePageSelection,
  csvOf,
  pageSlice,
  swapsRows,
  tableFields,
  useTableData,
  viewKey,
}
