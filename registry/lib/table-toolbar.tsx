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
  MenuItemPair,
  MenuSeparator,
  MenuTrigger,
} from '@/registry/components/kino/menu'
import { SearchField } from '@/registry/components/kino/search-field'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import { AppliedFilters, FilterIcon } from '@/registry/lib/applied-filters'
import {
  type Condition,
  conditionId,
  describe,
  type Filter,
  type FilterRange,
  firstCondition,
  isGroup,
  isRelative,
  type Relative,
  rangeText,
  replaceItem,
  sameRange,
} from '@/registry/lib/filter'
import { focusAfterLeaving } from '@/registry/lib/flow'
import { RowShortcut } from '@/registry/lib/list-rows'
import { numberFormatter } from '@/registry/lib/number-format'
import { mergeRefs } from '@/registry/lib/refs'
import { followHeight } from '@/registry/lib/resize'
import type { TableColumn, TableData, TableRangeOption } from '@/registry/lib/table-data'
import { type PartProps, renderElement } from '@ui-sdk/react/primitive'
import { type ComponentProps, useEffect, useMemo, useRef, useState } from 'react'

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
      // A container, so the search takes a row of its own at a phone's width
      // rather than squeezing beside one filter while the rest wrap under.
      className: cn(
        '@container/table-toolbar flex flex-wrap items-center gap-2',
        // The gap above a row of chips stays while it is empty, so the row brings its own below and the toolbar gives one back.
        'has-data-toolbar-chips:-mb-2',
        className,
      ),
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
  ref,
  ...props
}: Omit<
  ComponentProps<typeof SearchField>,
  'value' | 'defaultValue' | 'onValueChange' | 'count' | 'variant'
> & { table: TableData<Row> }) {
  const refs = useMemo(() => mergeRefs(table.searchRef, ref), [table.searchRef, ref])
  // The room it widens into: the rest of its line, so nothing beside it wraps.
  // At a phone's width its line is its own, so it fills it at rest and ends where the controls under it do.
  return (
    <search className='flex min-w-0 grow basis-(--search-field-width,15rem) @max-md/table-toolbar:basis-full @max-md/table-toolbar:[--search-field-width:100%]'>
      <SearchField
        variant='widen'
        aria-label={placeholder}
        placeholder={placeholder}
        value={table.search}
        onValueChange={(value) => table.setSearch(value)}
        loading={loading}
        // While new rows are on their way, the count would be the last ones'.
        count={table.filtered && !table.pending ? table.rowCount : undefined}
        ref={refs}
        {...props}
      />
    </search>
  )
}

/** A pick of `column`'s values, each with how many rows it would leave: the column's first `anyOf` condition. */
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
  const condition = firstCondition(table.filter, column, ['anyOf'])
  const picked: readonly string[] = condition?.value ?? []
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
                    withPicked(
                      table.filter,
                      column,
                      checked
                        ? [...picked, option.value]
                        : picked.filter((value) => value !== option.value),
                    ),
                  )
                }
              >
                {option.label}
                {count === undefined ? null : (
                  <RowShortcut>
                    {/* For an agent, which reads the row's text; a screen reader hears its aria-label. */}
                    <span className='sr-only'>, </span>
                    {count}
                  </RowShortcut>
                )}
              </MenuCheckboxItem>
            )
          })}
        </MenuGroup>
      </MenuContent>
    </Menu>
  )
}

/** A pick among `column`'s `ranges`, or any: the column's first `between` or `within` condition. */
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
  const range = firstCondition(table.filter, column, ['between', 'within'])?.value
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
                withRange(
                  table.filter,
                  column,
                  next === 'any' ? undefined : ranges[Number(next)]?.range,
                ),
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

/**
 * Which columns show, and which stay pinned at the start edge: the last one
 * shown can't be hidden. The pinned ones are listed first, in the order
 * pinned, as they were when the menu opened, so a row never moves under the
 * pointer that pinned it.
 */
function TableColumnsMenu<Row extends object>({
  table,
  className,
}: {
  table: TableData<Row>
  className?: string
}) {
  const [listed, setListed] = useState(table.pinnedColumns)
  const pinnable = table.allColumns.some((column) => table.canPin(column.id))
  const pinnedFirst = listed.flatMap((id) =>
    table.allColumns.filter((column) => column.id === id && table.canPin(id)),
  )
  const rest = table.allColumns.filter((column) => !pinnedFirst.includes(column))
  const row = (column: TableColumn<Row>) => {
    const show = (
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
    )
    if (!table.canPin(column.id)) return show
    const pinned = table.pinnedColumns.includes(column.id)
    return (
      <MenuItemPair key={column.id}>
        {show}
        <MenuCheckboxItem
          variant='icon'
          value={`pin:${column.id}`}
          aria-label={`Pin ${column.label}`}
          checked={pinned}
          onCheckedChange={(checked) =>
            table.setPinnedColumns(
              checked
                ? [...table.pinnedColumns, column.id]
                : table.pinnedColumns.filter((id) => id !== column.id),
            )
          }
        >
          <IconPlaceholder
            lucide='PinIcon'
            tabler='IconPin'
            hugeicons='PinIcon'
            phosphor='PushPinIcon'
            remixicon='RiPushpinLine'
            aria-hidden
          />
        </MenuCheckboxItem>
      </MenuItemPair>
    )
  }
  return (
    <Menu onOpenChange={(open) => open && setListed(table.pinnedColumns)}>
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
      <MenuContent align='end' className={pinnable ? 'min-w-56' : 'min-w-44'}>
        {pinnedFirst.length > 0 ? (
          <>
            <MenuGroup>
              <MenuGroupLabel>Pinned</MenuGroupLabel>
              {pinnedFirst.map(row)}
            </MenuGroup>
            <MenuSeparator />
          </>
        ) : null}
        <MenuGroup>
          <MenuGroupLabel>
            {pinnedFirst.length > 0 ? 'Columns' : 'Show columns'}
          </MenuGroupLabel>
          {rest.map(row)}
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
  const chips = filterChips(table)
  return (
    <div
      ref={frame}
      data-toolbar-chips=''
      className={cn(
        'basis-full overflow-y-clip transition-[height] duration-(--motion-layout-duration) ease-(--motion-layout-easing) motion-reduce:transition-none',
        className,
      )}
    >
      <div
        ref={inner}
        className={cn(
          'flex flex-wrap items-center gap-1.5',
          chips.length > 0 && 'in-data-table-toolbar:pb-2',
        )}
      >
        <AppliedFilters
          applied={chips.map(({ key, text }) => ({ key, label: text }))}
          onRemove={(key, chip) => {
            const removed = chips.find((each) => each.key === key)
            if (!removed) return
            // Found now: by the next frame the chip has left the toolbar.
            const trigger = removed.column
              ? inToolbar(chip, `[data-filter-trigger="${CSS.escape(removed.column)}"]`)
              : null
            focusAfterLeaving(chip, 'button', () => trigger)
            table.setFilter(removed.rest)
          }}
          onClear={() => {
            const from = frame.current
            if (from)
              (
                inToolbar(from, 'input') ?? inToolbar(from, '[data-filter-trigger]')
              )?.focus()
            table.clearFilter()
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

/** The filter with `column`'s first `anyOf` picking `picked`: changed in place, added at the end, or taken out with nothing picked. */
function withPicked(filter: Filter, column: string, picked: readonly string[]): Filter {
  const condition = firstCondition(filter, column, ['anyOf'])
  if (picked.length === 0) return condition ? replaceItem(filter, condition.id) : filter
  if (condition) return replaceItem(filter, condition.id, { ...condition, value: picked })
  const added: Condition = {
    id: conditionId(),
    field: column,
    op: 'anyOf',
    value: picked,
  }
  return { ...filter, items: [...filter.items, added] }
}

/** The filter with `column`'s first `between` or `within` set to `range`, the same way. */
function withRange(
  filter: Filter,
  column: string,
  range: FilterRange | Relative | undefined,
): Filter {
  const condition = firstCondition(filter, column, ['between', 'within'])
  if (range === undefined) return condition ? replaceItem(filter, condition.id) : filter
  const next: Condition = isRelative(range)
    ? { id: condition?.id ?? conditionId(), field: column, op: 'within', value: range }
    : { id: condition?.id ?? conditionId(), field: column, op: 'between', value: range }
  return condition
    ? replaceItem(filter, condition.id, next)
    : { ...filter, items: [...filter.items, next] }
}

/** One chip, the column whose menu takes focus once it is removed, and the filter left without it. */
interface FilterChip {
  key: string
  column: string | undefined
  text: string
  rest: Filter
}

/**
 * The chips for the filter, in its order. What the menus make reads as they
 * do: an `anyOf` a chip per value, “Status: Paid”, and a range its label.
 * Anything else, such as a group, is one chip in the filter's words.
 */
function filterChips<Row extends object>(table: TableData<Row>): FilterChip[] {
  const { filter, allColumns: columns, locale } = table
  return filter.items.flatMap((item): FilterChip[] => {
    const rest = replaceItem(filter, item.id)
    if (isGroup(item)) {
      return [
        {
          key: item.id,
          column: undefined,
          text: describe(item, table.fields, locale),
          rest,
        },
      ]
    }
    const label = labelOf(columns, item.field)
    const found = columns.find(({ id }) => id === item.field)
    if (item.op === 'anyOf') {
      return item.value.map((value) => {
        const left = item.value.filter((each) => each !== value)
        return {
          key: `${item.id}:${value}`,
          column: item.field,
          text: `${label}: ${found?.options?.find((option) => option.value === value)?.label ?? value}`,
          rest:
            left.length > 0
              ? replaceItem(filter, item.id, { ...item, value: left })
              : rest,
        }
      })
    }
    if (item.op === 'between' || item.op === 'within') {
      return [
        {
          key: item.id,
          column: item.field,
          text: `${label}: ${rangeLabel(item.value, found?.ranges ?? [], locale)}`,
          rest,
        },
      ]
    }
    return [
      {
        key: item.id,
        column: item.field,
        text: describe(item, table.fields, locale),
        rest,
      },
    ]
  })
}

/** A range's words: its label among `ranges`, else its ends or its days as `locale` writes them. */
function rangeLabel(
  range: FilterRange | Relative,
  ranges: readonly TableRangeOption[],
  locale: string,
): string {
  const listed = ranges.find((each) => sameRange(each.range, range))
  if (listed) return listed.label
  return rangeText(range, locale)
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
