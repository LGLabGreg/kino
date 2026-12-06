'use client'

import { Badge } from '@/registry/components/kino/badge'
import { Button } from '@/registry/components/kino/button'
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from '@/registry/components/kino/menu'
import { SearchField } from '@/registry/components/kino/search-field'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import { AppliedFilters } from '@/registry/lib/applied-filters'
import { formatDate, formatDateRange } from '@/registry/lib/dates'
import { focusAfterLeaving } from '@/registry/lib/flow'
import { numberFormatter } from '@/registry/lib/number-format'
import { followHeight } from '@/registry/lib/resize'
import type {
  TableColumn,
  TableData,
  TableFilter,
  TableRange,
  TableRangeOption,
} from '@/registry/lib/table-data'
import { type PartProps, renderElement } from '@ui-sdk/react/primitive'
import { type ComponentProps, useEffect, useRef } from 'react'

import { cn } from '@/lib/utils'

/*
 * The controls over a Table that drive its view from `useTableData`: a
 * search, a filter per column, the filters in use as chips, and the columns
 * menu. Their words come from the columns, so a filter and its chip say the
 * same thing.
 */

/** A row of the parts, which wraps; the chips take a row of their own under the controls. */
function TableToolbar({
  className,
  render,
  ...props
}: Omit<PartProps<'div'>, 'className'> & { className?: string }) {
  return renderElement(
    'div',
    {
      'data-table-toolbar': '',
      className: cn('flex flex-wrap items-center gap-2', className),
      ...props,
    },
    render,
  )
}

/** The search, which shows how many rows match while the view is filtered. */
function TableSearch<Row extends object>({
  table,
  placeholder,
  loading,
  ...props
}: Omit<
  ComponentProps<typeof SearchField>,
  'value' | 'defaultValue' | 'onValueChange' | 'count' | 'variant'
> & { table: TableData<Row> }) {
  // The room it widens into: the rest of its line, so nothing beside it wraps.
  return (
    <search className='flex min-w-0 grow basis-(--search-field-width,15rem)'>
      <SearchField
        variant='widen'
        aria-label={placeholder}
        placeholder={placeholder}
        value={table.search}
        onValueChange={(value) => table.setSearch(value)}
        loading={loading}
        // While new rows are on their way, the count would be the last ones'.
        count={table.filtered && !table.pending ? table.rowCount : undefined}
        {...props}
      />
    </search>
  )
}

function FilterIcon() {
  return (
    <IconPlaceholder
      lucide='ListFilterIcon'
      tabler='IconFilter'
      hugeicons='FilterHorizontalIcon'
      phosphor='FunnelSimpleIcon'
      remixicon='RiFilter3Line'
      aria-hidden
    />
  )
}

/** A pick of `column`'s values, each with how many rows it would leave. */
function TableOptionsFilter<Row extends object>({
  table,
  column,
  className,
}: {
  table: TableData<Row>
  column: string
  className?: string
}) {
  const label = labelOf(table.allColumns, column)
  const filter = table.filters[column]
  const picked: readonly string[] = filter && !isRange(filter) ? filter : []
  const format = numberFormatter(table.locale)
  return (
    <Menu>
      <MenuTrigger
        data-filter-trigger={column}
        aria-label={
          picked.length > 0
            ? `Filter by ${label}, ${format.format(picked.length)} picked`
            : `Filter by ${label}`
        }
        render={<Button variant='outline' className={className} />}
      >
        <FilterIcon />
        {label}
        {picked.length > 0 ? (
          <Badge variant='secondary' className='-me-1'>
            {format.format(picked.length)}
          </Badge>
        ) : null}
      </MenuTrigger>
      <MenuContent align='start' className='min-w-48'>
        <MenuGroup>
          <MenuGroupLabel>Show only</MenuGroupLabel>
          {table.facets(column).map((option) => {
            const count =
              option.count === undefined ? undefined : format.format(option.count)
            return (
              <MenuCheckboxItem
                key={option.value}
                value={option.value}
                label={option.label}
                aria-label={
                  count === undefined ? option.label : `${option.label}, ${count}`
                }
                checked={picked.includes(option.value)}
                onCheckedChange={(checked) =>
                  table.setFilter(
                    column,
                    checked
                      ? [...picked, option.value]
                      : picked.filter((value) => value !== option.value),
                  )
                }
              >
                {option.label}
                {count === undefined ? null : (
                  <span className='text-muted-foreground ms-auto ps-4 text-xs tabular-nums'>
                    {/* For an agent, which reads the row's text; a screen reader hears its aria-label. */}
                    <span className='sr-only'>, </span>
                    {count}
                  </span>
                )}
              </MenuCheckboxItem>
            )
          })}
        </MenuGroup>
      </MenuContent>
    </Menu>
  )
}

/** A pick among `column`'s `ranges`, or any. */
function TableRangeFilter<Row extends object>({
  table,
  column,
  className,
}: {
  table: TableData<Row>
  column: string
  className?: string
}) {
  const label = labelOf(table.allColumns, column)
  const ranges = table.allColumns.find(({ id }) => id === column)?.ranges ?? []
  const filter = table.filters[column]
  const range = filter && isRange(filter) ? filter : undefined
  const at = range ? ranges.findIndex((each) => sameRange(each.range, range)) : -1
  // A range set from elsewhere that isn't listed checks no row: the trigger says what it is.
  const value = range === undefined ? 'any' : at === -1 ? 'unlisted' : String(at)
  return (
    <Menu>
      <MenuTrigger
        data-filter-trigger={column}
        aria-label={
          range
            ? `Filter by ${label}: ${rangeLabel(range, ranges, table.locale)}`
            : `Filter by ${label}`
        }
        render={<Button variant='outline' className={className} />}
      >
        <FilterIcon />
        {range ? rangeLabel(range, ranges, table.locale) : label}
      </MenuTrigger>
      <MenuContent align='start' className='min-w-48'>
        <MenuGroup>
          <MenuGroupLabel>{label}</MenuGroupLabel>
          <MenuRadioGroup
            value={value}
            onValueChange={(next) =>
              table.setFilter(
                column,
                next === 'any' ? undefined : ranges[Number(next)]?.range,
              )
            }
          >
            <MenuRadioItem value='any' closeOnSelect>
              Any
            </MenuRadioItem>
            {ranges.map((each, index) => (
              <MenuRadioItem key={each.label} value={String(index)} closeOnSelect>
                {each.label}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
      </MenuContent>
    </Menu>
  )
}

/** Which columns show. The last one shown can't be hidden. */
function TableColumnsMenu<Row extends object>({
  table,
  className,
}: {
  table: TableData<Row>
  className?: string
}) {
  return (
    <Menu>
      <MenuTrigger
        render={<Button variant='outline' className={cn('ms-auto', className)} />}
      >
        <IconPlaceholder
          lucide='SlidersHorizontalIcon'
          tabler='IconAdjustmentsHorizontal'
          hugeicons='SlidersHorizontalIcon'
          phosphor='SlidersHorizontalIcon'
          remixicon='RiEqualizerLine'
          aria-hidden
        />
        Columns
      </MenuTrigger>
      <MenuContent align='end' className='min-w-44'>
        <MenuGroup>
          <MenuGroupLabel>Show columns</MenuGroupLabel>
          {table.allColumns.map((column) => (
            <MenuCheckboxItem
              key={column.id}
              value={column.id}
              checked={!table.hiddenColumns.includes(column.id)}
              disabled={!table.canHide(column.id)}
              onCheckedChange={(checked) =>
                table.setHiddenColumns(
                  checked
                    ? table.hiddenColumns.filter((id) => id !== column.id)
                    : [...table.hiddenColumns, column.id],
                )
              }
            >
              {column.label}
            </MenuCheckboxItem>
          ))}
        </MenuGroup>
      </MenuContent>
    </Menu>
  )
}

/** The filters in use, as chips that remove them, and Clear all once there are two. */
function TableFilterChips<Row extends object>({
  table,
  className,
}: {
  table: TableData<Row>
  className?: string
}) {
  const frame = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!frame.current || !inner.current) return
    return followHeight(frame.current, inner.current)
  }, [])
  const chips = filterChips(table.allColumns, table.filters, table.locale)
  return (
    <div
      ref={frame}
      className={cn(
        'basis-full overflow-clip transition-[height] duration-(--motion-layout-duration) ease-(--motion-layout-easing) motion-reduce:transition-none',
        className,
      )}
    >
      <div ref={inner} className='flex flex-wrap items-center gap-1.5'>
        <AppliedFilters
          applied={chips.map(({ key, text }) => ({ key, label: text }))}
          onRemove={(key, chip) => {
            const removed = chips.find((each) => each.key === key)
            if (!removed) return
            // Found now: by the next frame the chip has left the toolbar.
            const trigger = inToolbar(
              chip,
              `[data-filter-trigger="${CSS.escape(removed.column)}"]`,
            )
            focusAfterLeaving(chip, 'button', () => trigger)
            table.setFilter(removed.column, removed.rest)
          }}
          onClear={() => {
            const from = frame.current
            if (from)
              (
                inToolbar(from, 'input') ?? inToolbar(from, '[data-filter-trigger]')
              )?.focus()
            table.clearFilters()
          }}
        />
      </div>
    </div>
  )
}

/** The control `selector` picks in the toolbar around `from`. */
function inToolbar(from: HTMLElement, selector: string) {
  return (
    from.closest('[data-table-toolbar]')?.querySelector<HTMLElement>(selector) ?? null
  )
}

/** One value or range in use, and the filter left once it is removed. */
interface FilterChip {
  key: string
  column: string
  text: string
  rest: readonly string[] | undefined
}

/** The chips for `filters`, in their order, each worded from its column. */
function filterChips<Row>(
  columns: readonly TableColumn<Row>[],
  filters: TableData<object>['filters'],
  locale: string,
): FilterChip[] {
  return Object.entries(filters).flatMap(([column, filter]): FilterChip[] => {
    const label = labelOf(columns, column)
    const found = columns.find(({ id }) => id === column)
    if (isRange(filter)) {
      const range = filter
      return [
        {
          key: column,
          column,
          text: `${label}: ${rangeLabel(range, found?.ranges ?? [], locale)}`,
          rest: undefined,
        },
      ]
    }
    const picked: readonly string[] = filter
    return picked.map((value) => ({
      key: `${column}:${value}`,
      column,
      text: `${label}: ${found?.options?.find((option) => option.value === value)?.label ?? value}`,
      rest: picked.filter((each) => each !== value),
    }))
  })
}

/** A range's words: its label among `ranges`, else its ends as `locale` writes them. */
function rangeLabel(
  range: TableRange,
  ranges: readonly TableRangeOption[],
  locale: string,
): string {
  const listed = ranges.find((each) => sameRange(each.range, range))
  if (listed) return listed.label
  const write = (end: number | string) =>
    typeof end === 'number'
      ? numberFormatter(locale).format(end)
      : formatDate(end, locale, { dateStyle: 'medium' })
  const { from, to } = range
  if (typeof from === 'string' && typeof to === 'string')
    return formatDateRange(from, to, locale, { dateStyle: 'medium' })
  if (from !== undefined && to !== undefined) return `${write(from)} to ${write(to)}`
  if (from !== undefined) return `from ${write(from)}`
  return to === undefined ? '' : `to ${write(to)}`
}

function isRange(filter: TableFilter): filter is TableRange {
  return !Array.isArray(filter)
}

function sameRange(a: TableRange, b: TableRange) {
  return a.from === b.from && a.to === b.to
}

function labelOf<Row>(columns: readonly TableColumn<Row>[], column: string) {
  return columns.find(({ id }) => id === column)?.label ?? column
}

export {
  TableColumnsMenu,
  TableFilterChips,
  TableOptionsFilter,
  TableRangeFilter,
  TableSearch,
  TableToolbar,
}

export { rangeLabel }
