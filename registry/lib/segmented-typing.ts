import {
  dayPeriodNames,
  daysInMonth,
  isISODate,
  monthOf,
  monthParts,
  parseDate,
  today,
} from '@/registry/lib/dates'
import { type RefCallback, useCallback } from 'react'

/*
 * What a person types or pastes into a date's or a time's segments, read the
 * way they mean it. A part that contradicts the one just typed is emptied,
 * and the field asks for it: 31 typed over a day in November keeps the 31 and
 * empties the month. ui-sdk (0.1.0-beta.26) changes the typed part instead,
 * holding each number to what the rest of the field already says. A year of
 * two digits is the nearest one, and a paste is read in the locale's own
 * words.
 */

/** What the helper asks of ui-sdk's Date input or Time input controller. */
interface SegmentsController {
  setValue: (
    value: string | null,
    options?: { reason?: 'input-change' | 'paste'; event?: Event },
  ) => boolean
}

type DatePart = 'day' | 'month' | 'year'

const pad = (value: number, length: number) => String(value).padStart(length, '0')

/** The year two typed digits mean: the one from 79 years back to 20 ahead. */
export function fullYear(short: number, now = monthParts(monthOf(today())).year): number {
  const latest = now + 20
  const year = Math.floor(latest / 100) * 100 + short
  return year > latest ? year - 100 : year
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A pasted time as `HH:mm:ss`, on either clock: 14:30, 9:15 AM, 9:15am, 9 pm
 * or 0915, with the words before it, such as its date, in `rest`.
 */
function readTime(text: string, locale: string): { time: string; rest: string } | null {
  const [am, pm] = dayPeriodNames(locale).map((name) => name.toLowerCase())
  const morning = [am, 'am', 'a.m.']
  const evening = [pm, 'pm', 'p.m.']
  const period = [...morning, ...evening]
    .sort((a, b) => b.length - a.length)
    .map(escaped)
    .join('|')
  const match = new RegExp(
    String.raw`(?:^|[\s,])(?:(${period})\s*)?(\d{1,2})(?:[:.]?(\d{2}))?(?:[:.](\d{2}))?(?:\s*(${period}))?$`,
  ).exec(text)
  if (!match) return null
  const [, before, hours, minutes, seconds = '00', after] = match
  const half = before ?? after
  // A number alone is not a time.
  if (minutes === undefined && half === undefined) return null
  let hour = Number(hours)
  if (half !== undefined) {
    if (hour < 1 || hour > 12) return null
    hour = (hour % 12) + (evening.includes(half) ? 12 : 0)
  }
  const minute = Number(minutes ?? 0)
  if (hour > 23 || minute > 59 || Number(seconds) > 59) return null
  return {
    time: `${pad(hour, 2)}:${pad(minute, 2)}:${seconds}`,
    rest: text.slice(0, match.index),
  }
}

/** Pasted text as the ISO value a field with these parts holds, or null where it isn't one written in `locale`. */
export function readPasted(
  pasted: string,
  { date, time, locale }: { date: boolean; time: boolean; locale: string },
): string | null {
  const text = pasted
    .replace(/[\u200E\u200F\u061C]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
  if (!time) return null
  const read = readTime(text, locale)
  if (!read) return null
  const rest = read.rest.replace(/[\s,]+$/, '')
  if (!date) return rest === '' ? read.time : null
  // A time run into a date, such as the 2026 of 27 11 2026, has no colon or period of its own.
  if (/^\d+$/.test(text.slice(read.rest.length).replace(/[\s,]/g, ''))) return null
  const day = parseDate(rest, locale)
  return day ? `${day}T${read.time}` : null
}

const inputsOf = (root: HTMLElement) =>
  new Map(
    [...root.querySelectorAll<HTMLInputElement>('[data-segment] input')].map((input) => [
      input.closest<HTMLElement>('[data-segment]')?.dataset.segment ?? '',
      input,
    ]),
  )

/** Hands ui-sdk's segment an edit, as the browser hands it a key: ui-sdk (0.1.0-beta.26) has no call that types into one. */
function send(input: HTMLInputElement, inputType: string, data: string | null = null) {
  input.dispatchEvent(
    new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true }),
  )
}

const type = (input: HTMLInputElement, digits: string) => {
  for (const digit of digits) send(input, 'insertText', digit)
}

function listen(root: HTMLElement, controller: SegmentsController, locale: string) {
  // Its own edits pass through.
  let busy = false
  /** A month or year emptied for a day that may still turn out to fit it: the 3 of 31, over February. */
  let aside: { part: DatePart; digits: string } | null = null

  const edit = (work: () => void) => {
    busy = true
    work()
    busy = false
  }
  /** Edits with focus held where the person put it: a part typed to its end hands focus to the next. */
  const editInPlace = (work: () => void) => {
    const inputs = [...inputsOf(root).values()]
    for (const input of inputs) input.focus = () => {}
    edit(work)
    // Back to the element's own.
    for (const input of inputs) Reflect.deleteProperty(input, 'focus')
  }
  const at = (part: string) => inputsOf(root).get(part)
  const number = (part: string) => Number(at(part)?.value) || null

  /** Empties `part`, then types again what was half typed in `typing`, which emptying another part drops. */
  function empty(part: DatePart, typing: HTMLInputElement, half: string) {
    const input = at(part)
    if (!input?.value) return
    edit(() => {
      send(input, 'deleteContentForward')
      type(typing, half)
    })
  }

  /** The whole value the segments show, with `changed` in it, or null while a part is missing. */
  function whole(changed: Partial<Record<DatePart, number>>): string | null {
    const inputs = inputsOf(root)
    if ([...inputs.values()].some((input) => input.value === '')) {
      const missing = [...inputs].filter(([, input]) => input.value === '')
      if (missing.some(([part]) => changed[part as DatePart] === undefined)) return null
    }
    const of = (part: DatePart) => changed[part] ?? number(part) ?? 0
    const day = `${pad(of('year'), 4)}-${pad(of('month'), 2)}-${pad(of('day'), 2)}`
    if (!isISODate(day)) return null
    const hours = inputs.get('hour')?.value
    if (hours === undefined) return day
    const half = inputs.get('dayPeriod')?.value
    const hour =
      half === undefined
        ? Number(hours)
        : (Number(hours) % 12) + (half === dayPeriodNames(locale)[1] ? 12 : 0)
    const rest = ['minute', 'second'].map((part) => inputs.get(part)?.value ?? '00')
    return `${day}T${[pad(hour, 2), ...rest.map((text) => text.padStart(2, '0'))].join(':')}`
  }

  function onDigit(part: string, input: HTMLInputElement, digit: string) {
    // What is half typed shows without its leading zeros.
    const width = part === 'year' ? 4 : 2
    const half = input.value.length < width ? input.value : ''
    if (part === 'day') {
      const month = number('month')
      if (!month) return
      // A 3 can still become 30 or 31.
      const day = half === '' && digit === '3' ? 30 : Number(half + digit)
      if (day > 31 || day <= daysInMonth(month, number('year'))) return
      const other = day <= daysInMonth(month, null) ? 'year' : 'month'
      const digits = at(other)?.value ?? ''
      empty(other, input, half)
      aside = { part: other, digits }
      return
    }
    const day = number('day')
    if (!day) return
    if (part === 'month') {
      let month = Number(half + digit)
      if (month > 12) month = Number(digit)
      // A 1 can still become 10, 11 or 12, and January is as long as any.
      if (month < 1 || day <= daysInMonth(month, number('year'))) return
      empty(day <= daysInMonth(month, null) ? 'year' : 'day', input, half)
    } else if (part === 'year' && half.length === 3) {
      const month = number('month')
      if (month && day > daysInMonth(month, Number(half + digit)))
        empty('day', input, half)
    }
  }

  function onBeforeInput(event: InputEvent) {
    const input = event.target
    if (busy || !event.cancelable || !(input instanceof HTMLInputElement)) return
    if (input.readOnly || input.disabled) return
    const { data, inputType } = event
    if (!inputType.startsWith('insert') || !data) return
    if (!/^\d$/.test(data)) {
      // A separator, which ui-sdk ends the segment at.
      finishYear(event)
      return
    }
    const part = input.closest<HTMLElement>('[data-segment]')?.dataset.segment
    if (part) onDigit(part, input, data)
  }

  /** Writes a year of two digits in full, before ui-sdk takes it as the year 27. */
  function finishYear(event: Event) {
    const input = at('year')
    if (!input || event.target !== input || input.readOnly) return
    if (input.value.length === 0 || input.value.length > 2) return
    const year = fullYear(Number(input.value))
    const value = whole({ year })
    if (value !== null) {
      edit(() => controller.setValue(value, { reason: 'input-change', event }))
      return
    }
    // A part is missing, or this year has no such day, which is asked for again.
    const day = number('day')
    const month = number('month')
    const wrong = day && month && day > daysInMonth(month, year) ? at('day') : undefined
    editInPlace(() => {
      if (wrong) send(wrong, 'deleteContentForward')
      send(input, 'deleteContentForward')
      type(input, pad(year, 4))
    })
  }

  /** What `aside` puts back, once the day typed over it turns out to fit. */
  function kept() {
    const held = aside
    if (!held) return null
    aside = null
    if (at(held.part)?.value !== '') return null
    const changed = { [held.part]: Number(held.digits) }
    const month = changed.month ?? number('month')
    const year = changed.year ?? number('year')
    const day = number('day')
    if (day && month && day > daysInMonth(month, year)) return null
    return { ...held, value: whole(changed) }
  }

  function onFocusOut(event: FocusEvent) {
    if (busy) return
    finishYear(event)
    const next = event.relatedTarget
    if (next instanceof Node && root.contains(next)) return
    const back = kept()
    if (back?.value) {
      const { value } = back
      edit(() => controller.setValue(value, { reason: 'input-change', event }))
    }
  }

  function onFocusIn(event: FocusEvent) {
    const input = event.target
    if (busy || !(input instanceof HTMLInputElement)) return
    if (aside && input === at('day')) return
    const back = kept()
    const other = back && at(back.part)
    if (other) editInPlace(() => type(other, back.digits))
  }

  function onKeyDown(event: KeyboardEvent) {
    if (!busy && event.key === 'Enter') finishYear(event)
  }

  function onPaste(event: ClipboardEvent) {
    const inputs = inputsOf(root)
    const first = [...inputs.values()][0]
    if (!first || first.readOnly || first.disabled) return
    const value = readPasted(event.clipboardData?.getData('text/plain') ?? '', {
      date: inputs.has('year'),
      time: inputs.has('hour'),
      locale,
    })
    if (value === null) return
    event.preventDefault()
    event.stopPropagation()
    controller.setValue(value, { reason: 'paste', event })
  }

  const signal = new AbortController()
  const options = { capture: true, signal: signal.signal }
  root.addEventListener('beforeinput', onBeforeInput, options)
  root.addEventListener('focusout', onFocusOut, options)
  root.addEventListener('focusin', onFocusIn, options)
  root.addEventListener('keydown', onKeyDown, options)
  root.addEventListener('paste', onPaste, options)
  return () => signal.abort()
}

/** The ref for the element around a field's segments, which reads what is typed and pasted in them. */
export function useSegmentTyping(
  controller: SegmentsController,
  locale: string,
): RefCallback<HTMLElement> {
  return useCallback(
    (root) => (root ? listen(root, controller, locale) : undefined),
    [controller, locale],
  )
}
