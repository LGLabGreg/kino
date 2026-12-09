import {
  addDays,
  addMonths,
  dateSpan,
  endOfWeek,
  firstOfMonth,
  formatDate,
  formatDateRange,
  isISODate,
  lastOfMonth,
  monthOf,
  monthParts,
  startOfWeek,
  type Weekday,
} from '@/registry/lib/dates'
import { numberFormatter } from '@/registry/lib/number-format'

/*
 * A filter as one tree of conditions, in plain JSON: the Table holds and runs
 * it, a filter builder draws and edits it, and a server reads it as written.
 */

export type FieldKind = 'text' | 'number' | 'date' | 'option' | 'person' | 'boolean'

export interface FilterOption {
  value: string
  label: string
  /** A person's picture. */
  avatar?: string
  /** How many rows have it, with the rest of the filter and the search applied. */
  count?: number
}

export interface FilterField {
  id: string
  label: string
  kind: FieldKind
  /** For option and person: what can be picked. */
  options?: readonly FilterOption[]
}

/** A number, or a `yyyy-mm-dd` date. */
export type Bound = number | string

/** Values from `from` to `to`, both included. Either end may be left open, never both. */
export interface FilterRange {
  from?: Bound
  to?: Bound
}

type Unit = 'day' | 'week' | 'month'

/** Days counted from today, so a saved view keeps rolling. */
export type Relative =
  | { last: number; unit: Unit }
  | { next: number; unit: Unit }
  | { this: 'day' | 'week' | 'month' | 'year' }

export type Condition = { id: string; field: string } & (
  | { op: 'contains' | 'notContains' | 'is' | 'isNot'; value: string }
  | { op: 'anyOf' | 'noneOf'; value: readonly string[] }
  | { op: 'eq' | 'lt' | 'lte' | 'gt' | 'gte'; value: Bound }
  | { op: 'on' | 'before' | 'after'; value: string }
  | { op: 'between'; value: FilterRange }
  | { op: 'within'; value: Relative }
  | { op: 'isTrue' | 'isFalse' | 'empty' | 'notEmpty' }
)

export type Operator = Condition['op']

/** Conditions under one join. A group holds conditions only: one level deep. */
export interface Group {
  id: string
  join: 'and' | 'or'
  conditions: readonly Condition[]
}

export interface Filter {
  join: 'and' | 'or'
  items: readonly (Condition | Group)[]
}

/** A row's value in a field: one value, or a list, such as its labels. */
export type FilterValue = string | number | boolean | null | undefined | readonly string[]

export interface MatchContext {
  /** Today, `yyyy-mm-dd`; while it is unknown, as on a server's render, `within` matches nothing. */
  today: string | null
  /** The day a week starts on, for `within { this: 'week' }`. */
  weekStart: Weekday
  /** The language text is lower-cased in. */
  locale?: string
}

/** The operators that fit each kind of field, in the order a menu lists them. */
export const OPERATORS: Record<FieldKind, readonly Operator[]> = {
  text: ['contains', 'notContains', 'is', 'isNot', 'empty', 'notEmpty'],
  number: ['eq', 'lt', 'lte', 'gt', 'gte', 'between', 'empty', 'notEmpty'],
  date: ['on', 'before', 'after', 'between', 'within', 'empty', 'notEmpty'],
  option: ['anyOf', 'noneOf', 'empty', 'notEmpty'],
  person: ['anyOf', 'noneOf', 'empty', 'notEmpty'],
  boolean: ['isTrue', 'isFalse'],
}

export const EMPTY_FILTER: Filter = { join: 'and', items: [] }

export function isGroup(item: Condition | Group): item is Group {
  return 'conditions' in item
}

let made = 0

/** A new id for a condition or a group. */
export function conditionId(): string {
  made += 1
  return `c${made.toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

function isBlank(value: FilterValue): value is null | undefined | '' {
  return value === null || value === undefined || value === ''
}

function isList(value: FilterValue): value is readonly string[] {
  return Array.isArray(value)
}

/** Two bounds in order, numbers by size and dates by day; null when they can't be compared. */
function compare(value: FilterValue, bound: Bound): number | null {
  if (typeof value === 'number' && typeof bound === 'number') return value - bound
  if (isISODate(value) && isISODate(bound))
    return value < bound ? -1 : value > bound ? 1 : 0
  return null
}

function inRange(value: FilterValue, { from, to }: FilterRange): boolean {
  if (from !== undefined) {
    const at = compare(value, from)
    if (at === null || at < 0) return false
  }
  if (to !== undefined) {
    const at = compare(value, to)
    if (at === null || at > 0) return false
  }
  return from !== undefined || to !== undefined
}

/** The days a relative range covers from `today`, both ends included. */
export function resolveRelative(
  relative: Relative,
  today: string,
  weekStart: Weekday,
): { from: string; to: string } {
  const shift = (count: number, unit: Unit) =>
    unit === 'day'
      ? addDays(today, count)
      : unit === 'week'
        ? addDays(today, count * 7)
        : addMonths(today, count)
  if ('last' in relative) {
    return { from: addDays(shift(-relative.last, relative.unit), 1), to: today }
  }
  if ('next' in relative) {
    const at = shift(relative.next, relative.unit)
    // A month that clamps (31 January to 28 February) lands on the span's last
    // day, which has no day after it in that month to stop before.
    const clamped = relative.unit === 'month' && addMonths(at, -relative.next) !== today
    return { from: today, to: clamped ? at : addDays(at, -1) }
  }
  switch (relative.this) {
    case 'day':
      return { from: today, to: today }
    case 'week':
      return { from: startOfWeek(today, weekStart), to: endOfWeek(today, weekStart) }
    case 'month':
      return { from: firstOfMonth(monthOf(today)), to: lastOfMonth(monthOf(today)) }
    case 'year': {
      const [from, to] = dateSpan(String(monthParts(monthOf(today)).year)) ?? [
        today,
        today,
      ]
      return { from, to }
    }
  }
}

function matchesCondition(
  condition: Condition,
  value: FilterValue,
  context: MatchContext,
): boolean {
  if (condition.op === 'empty') return isList(value) ? value.length === 0 : isBlank(value)
  if (condition.op === 'notEmpty')
    return isList(value) ? value.length > 0 : !isBlank(value)
  if (isList(value)) {
    if (condition.op === 'anyOf') {
      return (
        condition.value.length === 0 ||
        value.some((each) => condition.value.includes(each))
      )
    }
    if (condition.op === 'noneOf')
      return !value.some((each) => condition.value.includes(each))
    return false
  }
  if (isBlank(value)) {
    return (
      condition.op === 'notContains' ||
      condition.op === 'isNot' ||
      condition.op === 'noneOf' ||
      (condition.op === 'anyOf' && condition.value.length === 0)
    )
  }
  const lower = (text: string) => text.toLocaleLowerCase(context.locale)
  switch (condition.op) {
    case 'contains':
      return lower(String(value)).includes(lower(condition.value))
    case 'notContains':
      return !lower(String(value)).includes(lower(condition.value))
    case 'is':
      return lower(String(value)) === lower(condition.value)
    case 'isNot':
      return lower(String(value)) !== lower(condition.value)
    case 'anyOf':
      return condition.value.length === 0 || condition.value.includes(String(value))
    case 'noneOf':
      return !condition.value.includes(String(value))
    case 'isTrue':
      return value === true
    case 'isFalse':
      return value === false
    case 'between':
      return inRange(value, condition.value)
    case 'within': {
      if (context.today === null) return false
      return inRange(
        value,
        resolveRelative(condition.value, context.today, context.weekStart),
      )
    }
    case 'eq':
    case 'on':
      return compare(value, condition.value) === 0
    case 'lt':
    case 'before':
      return (compare(value, condition.value) ?? 0) < 0
    case 'lte':
      return (compare(value, condition.value) ?? 1) <= 0
    case 'gt':
    case 'after':
      return (compare(value, condition.value) ?? 0) > 0
    case 'gte':
      return (compare(value, condition.value) ?? -1) >= 0
  }
}

/**
 * Whether a row matches the filter: `read` gives its value in a field. An
 * empty filter or group matches every row, and so does an `anyOf` with
 * nothing picked.
 */
export function matches(
  filter: Filter,
  read: (field: string) => FilterValue,
  context: MatchContext,
): boolean {
  const test = (condition: Condition) =>
    matchesCondition(condition, read(condition.field), context)
  const all = <T>(items: readonly T[], join: 'and' | 'or', each: (item: T) => boolean) =>
    items.length === 0 || (join === 'and' ? items.every(each) : items.some(each))
  return all(filter.items, filter.join, (item) =>
    isGroup(item) ? all(item.conditions, item.join, test) : test(item),
  )
}

/** The filter with every top-level condition on `field` left out; groups stay. What a field's counts are worked out against. */
export function withoutField(filter: Filter, field: string): Filter {
  const items = filter.items.filter((item) => isGroup(item) || item.field !== field)
  return items.length === filter.items.length ? filter : { ...filter, items }
}

const LABELS: Record<Operator, string> = {
  contains: 'contains',
  notContains: 'does not contain',
  is: 'is',
  isNot: 'is not',
  anyOf: 'is any of',
  noneOf: 'is none of',
  eq: 'is',
  lt: 'is less than',
  lte: 'is at most',
  gt: 'is more than',
  gte: 'is at least',
  on: 'is on',
  before: 'is before',
  after: 'is after',
  between: 'is between',
  within: 'is within',
  isTrue: 'is yes',
  isFalse: 'is no',
  empty: 'is empty',
  notEmpty: 'is not empty',
}

/** An operator's words; `anyOf` and `noneOf` read “is” and “is not” with one value picked, as Linear does. */
export function operatorLabel(op: Operator, count = 2): string {
  if (count <= 1 && op === 'anyOf') return 'is'
  if (count <= 1 && op === 'noneOf') return 'is not'
  return LABELS[op]
}

const UNITS: Record<Unit, [string, string]> = {
  day: ['day', 'days'],
  week: ['week', 'weeks'],
  month: ['month', 'months'],
}

/** A relative range in words: “the last 7 days”, “this week”, “today”. */
export function relativeLabel(relative: Relative): string {
  if ('this' in relative)
    return relative.this === 'day' ? 'today' : `this ${relative.this}`
  const count = 'last' in relative ? relative.last : relative.next
  const unit = UNITS[relative.unit][count === 1 ? 0 : 1]
  const which = 'last' in relative ? 'last' : 'next'
  return count === 1 ? `the ${which} ${unit}` : `the ${which} ${count} ${unit}`
}

/** A bound as `locale` writes it: a date in full words, a number with its separators. */
export function boundLabel(bound: Bound, locale?: string): string {
  if (typeof bound === 'number') return numberFormatter(locale).format(bound)
  return isISODate(bound) ? formatDate(bound, locale, { dateStyle: 'medium' }) : bound
}

/**
 * A range in words, as a chip or a menu's button shows it: “1,000 to 5,000”,
 * “Nov 1 – 30, 2026”, “at least 1,000”, “on or before Dec 3, 2026”, “the last 7 days”.
 */
export function rangeText(range: FilterRange | Relative, locale?: string): string {
  if (isRelative(range)) return relativeLabel(range)
  const { from, to } = range
  if (
    typeof from === 'string' &&
    typeof to === 'string' &&
    isISODate(from) &&
    isISODate(to)
  )
    return formatDateRange(from, to, locale, { dateStyle: 'medium' })
  if (from !== undefined && to !== undefined)
    return `${boundLabel(from, locale)} to ${boundLabel(to, locale)}`
  const dated = isISODate(from) || isISODate(to)
  if (from !== undefined)
    return `${dated ? 'on or after' : 'at least'} ${boundLabel(from, locale)}`
  return to === undefined
    ? ''
    : `${dated ? 'on or before' : 'at most'} ${boundLabel(to, locale)}`
}

/** A condition in words, split where its chip's segments split: “Status”, “is any of”, “Paid, Open”. `value` is null for an operator that takes none. */
export interface ConditionParts {
  field: string
  op: string
  value: string | null
}

/**
 * A condition in words, in parts. `names` caps how many picked options are
 * named before “and 2 more”: a chip's value, where the whole list wouldn't fit.
 */
export function conditionParts(
  condition: Condition,
  field: FilterField | undefined,
  locale?: string,
  { names: shown }: { names?: number } = {},
): ConditionParts {
  const label = field?.label ?? condition.field
  const parts = (op: string, value: string | null = null) => ({ field: label, op, value })
  switch (condition.op) {
    case 'contains':
    case 'notContains':
    case 'is':
    case 'isNot':
      return parts(operatorLabel(condition.op), `“${condition.value}”`)
    case 'anyOf':
    case 'noneOf': {
      const names = condition.value.map(
        (value) =>
          field?.options?.find((option) => option.value === value)?.label ?? value,
      )
      const cut = shown !== undefined && names.length > shown
      return parts(
        operatorLabel(condition.op, names.length),
        cut
          ? `${names.slice(0, shown).join(', ')} and ${names.length - shown} more`
          : names.join(', '),
      )
    }
    case 'between':
      return parts('is', rangeText(condition.value, locale))
    case 'within':
      return parts(
        'this' in condition.value ? 'is' : 'is in',
        relativeLabel(condition.value),
      )
    case 'isTrue':
    case 'isFalse':
    case 'empty':
    case 'notEmpty':
      return parts(operatorLabel(condition.op))
    default:
      return parts(operatorLabel(condition.op), boundLabel(condition.value, locale))
  }
}

function conditionWords(
  condition: Condition,
  field: FilterField | undefined,
  locale?: string,
): string {
  const { field: label, op, value } = conditionParts(condition, field, locale)
  return value === null ? `${label} ${op}` : `${label} ${op} ${value}`
}

/** A condition or a group in words, for its chip: “Status is any of Paid, Open”; a group's conditions joined by “and” or “or”. */
export function describe(
  item: Condition | Group,
  fields: readonly FilterField[],
  locale?: string,
): string {
  const words = (condition: Condition) =>
    conditionWords(
      condition,
      fields.find((field) => field.id === condition.field),
      locale,
    )
  return isGroup(item) ? item.conditions.map(words).join(` ${item.join} `) : words(item)
}

/** The first top-level condition on `field` with one of `ops`: the one a toolbar's menu shows and edits. */
export function firstCondition<Op extends Operator>(
  filter: Filter,
  field: string,
  ops: readonly Op[],
): (Condition & { op: Op }) | undefined {
  return filter.items.find(
    (item): item is Condition & { op: Op } =>
      !isGroup(item) &&
      item.field === field &&
      (ops as readonly Operator[]).includes(item.op),
  )
}

/** The filter with the top-level item `id` replaced by `next`, or taken out without one. */
export function replaceItem(
  filter: Filter,
  id: string,
  next?: Condition | Group,
): Filter {
  return {
    ...filter,
    items: filter.items.flatMap((item) => (item.id !== id ? [item] : next ? [next] : [])),
  }
}

/** Whether a range's value is a `Relative`, for `within`, rather than a `FilterRange`, for `between`. */
export function isRelative(value: unknown): value is Relative {
  return (
    typeof value === 'object' &&
    value !== null &&
    ('last' in value || 'next' in value || 'this' in value)
  )
}

export type ValueShape = 'text' | 'list' | 'bound' | 'day' | 'range' | 'relative' | 'none'

/** What kind of value an operator takes. */
export function valueShape(op: Operator): ValueShape {
  switch (op) {
    case 'contains':
    case 'notContains':
    case 'is':
    case 'isNot':
      return 'text'
    case 'anyOf':
    case 'noneOf':
      return 'list'
    case 'eq':
    case 'lt':
    case 'lte':
    case 'gt':
    case 'gte':
      return 'bound'
    case 'on':
    case 'before':
    case 'after':
      return 'day'
    case 'between':
      return 'range'
    case 'within':
      return 'relative'
    default:
      return 'none'
  }
}

/** Whether a value is a `FilterRange`, for `between`, with at least one end. */
export function isRange(value: unknown): value is FilterRange {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !isRelative(value) &&
    ('from' in value || 'to' in value)
  )
}

function isBound(value: unknown): value is Bound {
  return (typeof value === 'number' && Number.isFinite(value)) || isISODate(value)
}

/** The condition an operator and a value make, or null while the value isn't whole for it, as a condition being made is. */
export function toCondition(entry: {
  id: string
  field: string
  op: Operator
  value?: unknown
}): Condition | null {
  const { id, field, op, value } = entry
  const made = { id, field, op, value } as Condition
  switch (valueShape(op)) {
    case 'none':
      return { id, field, op } as Condition
    case 'text':
      return typeof value === 'string' && value.trim() !== '' ? made : null
    case 'list':
      return Array.isArray(value) && value.length > 0 ? made : null
    case 'bound':
      return isBound(value) ? made : null
    case 'day':
      return isISODate(value) ? made : null
    case 'range':
      return isRange(value) &&
        (value.from === undefined || isBound(value.from)) &&
        (value.to === undefined || isBound(value.to))
        ? made
        : null
    case 'relative':
      return isRelative(value) ? made : null
  }
}

/** Whether two ranges, either kind, are the same. */
export function sameRange(a: FilterRange | Relative, b: FilterRange | Relative): boolean {
  if (isRelative(a) || isRelative(b)) {
    if (!isRelative(a) || !isRelative(b)) return false
    if ('this' in a || 'this' in b) return 'this' in a && 'this' in b && a.this === b.this
    return (
      a.unit === b.unit &&
      ('last' in a ? 'last' in b && a.last === b.last : 'next' in b && a.next === b.next)
    )
  }
  return a.from === b.from && a.to === b.to
}
