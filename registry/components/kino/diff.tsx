'use client'

import { Button } from '@/registry/components/kino/button'
import {
  Markdown,
  type MarkdownMark,
  type MarkdownSpan,
} from '@/registry/components/kino/markdown'
import { Switch } from '@/registry/components/kino/switch'
import { Toggle, ToggleIcon } from '@/registry/components/kino/toggle'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import { announce } from '@/registry/lib/announce'
import {
  CodeFoldButton,
  CodeHeader,
  CodeLine,
  CodeScroller,
  collapses,
  codeCardClassName,
  gutterWidth,
  lineFadeClassName,
  useCodeTokens,
} from '@/registry/lib/code-lines'
import { useControllable } from '@/registry/lib/controllable'
import { DiffCounts } from '@/registry/lib/diff-counts'
import {
  decisionWords,
  openLines,
  reviewFocusClassName,
  useReview,
} from '@/registry/lib/diff-decisions'
import {
  type CodeDiff as CodeDiffResult,
  diffCode,
  diffText,
  directionRuns,
  drawMarkdownChanges,
  type MarkdownDrawnPart,
  markdownChanges,
  type Resolution,
  type Resolved,
  type TextChange,
  type TextDiff as TextDiffResult,
  wordsOf,
} from '@/registry/lib/diff-math'
import type {
  DiffReviewDetails,
  DiffReviewOptions,
  DiffReviewRootState,
} from '@/registry/lib/diff-review'
import { flowItemClassName, useFlow } from '@/registry/lib/flow'
import { bringTopBack } from '@/registry/lib/fold'
import { numberFormatter } from '@/registry/lib/number-format'
import { markMounted, mergeRefs } from '@/registry/lib/refs'
import { useNarrowerThan } from '@/registry/lib/roomy'
import { type CodeLanguage, languageName } from '@/registry/lib/syntax'
import {
  type TextPiece,
  type TextRange,
  textRangeOf,
} from '@/registry/lib/text-selection'
import { type PartProps, usePart } from '@ui-sdk/react/primitive'
import { cva } from 'class-variance-authority'
import {
  type ComponentProps,
  createContext,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  use,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react'

import { cn } from '@/lib/utils'

/*
 * A change shown as a diff, with each piece accepted or rejected where it
 * sits. Code diff shows lines in a gutter, removed above added, with the
 * words a line changed marked inside it; Text diff shows words in running
 * prose, struck out and underlined. A decided change takes its side: the
 * other one leaves and what follows closes the gap, on `layout`.
 */

type DiffProps = Omit<PartProps<'div'>, 'className' | 'children'> & {
  before: string
  after: string
  /** Whether after has all arrived. Until it has, before past what after has reached stays as it is. */
  complete?: boolean
  /** What was decided about each change, by id. */
  resolved?: Resolved
  defaultResolved?: Resolved
  /** Called when changes are accepted or rejected, with the ones decided in `details.ids`. Without it, the diff only shows the changes. */
  onResolvedChange?: (resolved: Resolved, details: DiffReviewDetails) => void
  className?: string
}

const integer = numberFormatter(undefined, { maximumFractionDigits: 0 })

function AcceptIcon() {
  return (
    <IconPlaceholder
      lucide='CheckIcon'
      tabler='IconCheck'
      hugeicons='Tick02Icon'
      phosphor='CheckIcon'
      remixicon='RiCheckLine'
      aria-hidden
    />
  )
}

function RejectIcon() {
  return (
    <IconPlaceholder
      lucide='XIcon'
      tabler='IconX'
      hugeicons='Cancel01Icon'
      phosphor='XIcon'
      remixicon='RiCloseLine'
      aria-hidden
    />
  )
}

/** Accept and Reject for one change, named after where it is. */
function ChangeButtons({
  id,
  name,
  disabled,
  onDecide,
  compact = false,
}: {
  id: string
  /** Where the change is: "change at line 12". */
  name: string
  disabled: boolean
  onDecide: (resolution: Resolution, event: Event) => void
  /** Icons only, for a change inside prose. */
  compact?: boolean
}) {
  return (
    <>
      <Button
        variant='ghost'
        size={compact ? 'icon-xs' : 'xs'}
        aria-label={`Reject ${name}`}
        data-diff-reject={id}
        disabled={disabled}
        onClick={(event) => onDecide('rejected', event.nativeEvent)}
      >
        {compact ? <RejectIcon /> : 'Reject'}
      </Button>
      <Button
        variant={compact ? 'ghost' : 'secondary'}
        size={compact ? 'icon-xs' : 'xs'}
        aria-label={`Accept ${name}`}
        data-diff-accept={id}
        disabled={disabled}
        onClick={(event) => onDecide('accepted', event.nativeEvent)}
      >
        {compact ? <AcceptIcon /> : 'Accept'}
      </Button>
    </>
  )
}

/**
 * Reject and Accept for every open change at once: Accept all and Reject
 * all, or a whole rewrite's Reject and Accept, by what the caller names them.
 */
function DecideAll({
  words,
  names,
  confirm,
  primary = false,
  disabled,
  onAll,
  className,
  ...props
}: Omit<ComponentProps<'div'>, 'className' | 'children'> & {
  /** What each button reads: "Reject all" and "Accept all", or "Reject" and "Accept". */
  words: { reject: string; accept: string }
  /** What each button is called, such as "Accept all 4 changes". */
  names: { reject: string; accept: string }
  /** What the person is asked before an agent's Accept goes through. */
  confirm?: string
  /** Accept as the main action, where it is the one decision to make. */
  primary?: boolean
  disabled: boolean
  onAll: (resolution: Resolution, event: Event) => void
  className?: string
}) {
  return (
    <div {...props} className={cn('flex shrink-0 gap-0.5', className)}>
      <Button
        variant='ghost'
        size='xs'
        aria-label={names.reject}
        disabled={disabled}
        focusableWhenDisabled
        onClick={(event) => onAll('rejected', event.nativeEvent)}
      >
        {words.reject}
      </Button>
      <Button
        variant={primary ? 'default' : 'secondary'}
        size='xs'
        aria-label={names.accept}
        data-agent-confirm={confirm}
        disabled={disabled}
        focusableWhenDisabled
        onClick={(event) => onAll('accepted', event.nativeEvent)}
      >
        {words.accept}
      </Button>
    </div>
  )
}

const allWords = { reject: 'Reject all', accept: 'Accept all' }

/** Accept all or Reject all, from a press. */
function decideAll(
  review: {
    acceptAll: (event?: Event) => boolean | string
    rejectAll: (event?: Event) => boolean | string
  },
  resolution: Resolution,
  event: Event,
) {
  return resolution === 'accepted' ? review.acceptAll(event) : review.rejectAll(event)
}

/** Accept all and Reject all's names, with how many changes they decide. */
function allNames(open: number) {
  const count = `${integer.format(open)} changes`
  return { reject: `Reject all ${count}`, accept: `Accept all ${count}` }
}

/** A Code diff's header: the file, the lines it adds and removes, and what decides them all. */
function CodeDiffHeader({
  title,
  language,
  counts,
  children,
}: {
  title?: string
  language: CodeLanguage
  /** The lines its open changes add and remove. */
  counts: { added: number; removed: number }
  children?: ReactNode
}) {
  return (
    <CodeHeader data-slot='diff-header' title={title} language={language}>
      {counts.added + counts.removed > 0 ? (
        // The header leaves a button's room at its end, so words that end it, or its first row on a phone, take the rest of the surface's padding.
        <span className='inline-flex shrink-0 last:pe-[calc(var(--surface-padding)-0.375rem)] @max-sm/diff:pe-[calc(var(--surface-padding)-0.375rem)]'>
          <DiffCounts added={counts.added} removed={counts.removed} />
        </span>
      ) : null}
      {children}
    </CodeHeader>
  )
}

/** Where a review stands, in words: how many changes are still open, or how a rewrite decided as one went. */
function reviewWords({
  open,
  total,
  complete,
  whole,
}: {
  open: number
  total: number
  complete: boolean
  /** Decided as one: the count alone while open, and how the rewrite went once decided. */
  whole?: Resolution | 'open'
}) {
  const changes = (count: number) =>
    `${integer.format(count)} ${count === 1 ? 'change' : 'changes'}`
  if (!complete) return 'Writing changes'
  if (whole === 'accepted') return 'Rewrite accepted'
  if (whole === 'rejected') return 'Rewrite rejected'
  if (open === 0) return 'All changes decided'
  if (whole === 'open') return changes(open)
  return `${integer.format(open)} of ${changes(total)} to review`
}

/** How many of a review's changes are still open: for its foot, in the words of the page around it. */
function ReviewStatus(props: Parameters<typeof reviewWords>[0]) {
  return (
    <span dir='auto' className='text-muted-foreground min-w-0 text-xs tabular-nums'>
      <bdi>{reviewWords(props)}</bdi>
    </span>
  )
}

/**
 * Each Code diff change's name, by the line it starts on in the gutter as
 * the code reads now: kept and pending lines count, and a change counts the
 * side it shows (its added lines while open). A change's name follows it,
 * so what a screen reader or an agent hears matches the number a person sees.
 */
function codeChangeNames(
  diff: CodeDiffResult,
  resolved: Resolved,
  { startLine = 1, file }: { startLine?: number; file?: string } = {},
) {
  const names = new Map<string, string>()
  const where = file === undefined ? '' : ` in ${file}`
  let line = startLine
  for (const row of diff.rows) {
    if (row.kind !== 'change') {
      line++
      continue
    }
    names.set(row.change.id, `change at line ${integer.format(line)}${where}`)
    line +=
      resolved[row.change.id] === 'rejected'
        ? row.change.removed.length
        : row.change.added.length
  }
  return names
}

/** What a person hears as a change is lit: its name, then what it takes out and puts in. */
function litWords(change: TextChange, name: string) {
  const words = [
    change.removed.trim() ? `removes “${change.removed.trim()}”` : '',
    change.added.trim() ? `adds “${change.added.trim()}”` : '',
  ].filter(Boolean)
  return `${name[0].toUpperCase()}${name.slice(1)}: ${words.join(', ')}`
}

/** Each Text diff change's name, by its place among them. */
function textChangeNames(ids: readonly string[]) {
  return new Map(
    ids.map((id, index) => [
      id,
      `change ${integer.format(index + 1)} of ${integer.format(ids.length)}`,
    ]),
  )
}

/** A frame whose height follows the changes as they come and go, and takes each chunk's at once while after arrives. */
const frameClassName =
  'overflow-clip transition-[height] duration-(--motion-layout-duration) ease-(--motion-layout-easing) motion-reduce:transition-none data-arriving:transition-none'

// Before that after hasn't reached: plain text in the muted colour, with no syntax colours, which would fall under contrast.
const pendingLineClassName = 'text-muted-foreground'

// A change in prose: what leaves is struck through, what arrives underlined, each on its own tint.
const removedWordClassName =
  'bg-[color-mix(in_oklab,var(--code-removed)_14%,transparent)] text-[color-mix(in_oklch,var(--code-removed),var(--foreground)_35%)] line-through decoration-[color-mix(in_oklab,var(--code-removed)_70%,transparent)] forced-colors:decoration-[CanvasText]'
const addedWordClassName =
  'bg-[color-mix(in_oklab,var(--code-added)_14%,transparent)] underline decoration-(--code-added) decoration-2 underline-offset-3 forced-colors:decoration-[CanvasText]'

// A change that steps back while another is lit for a decision: its strike or underline stays, with no tint, in the muted colour.
const removedQuietClassName =
  'text-muted-foreground line-through decoration-muted-foreground forced-colors:decoration-[CanvasText]'
const addedQuietClassName =
  'text-muted-foreground underline decoration-muted-foreground decoration-2 underline-offset-3 forced-colors:decoration-[CanvasText]'

// The lit change, stepping, where forced colours drop its tint and colour: the system's highlight.
const litClassName =
  'forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] forced-colors:forced-color-adjust-none'

// A word's tint and line fade as its change is decided; the item around it moves.
const wordFadeClassName =
  'transition-[background-color,text-decoration-color,color] duration-(--motion-layout-duration) ease-(--motion-layout-fade-easing)'

/**
 * A piece of prose before it is laid out as items: a stretch of words with
 * its look, or something set among them.
 */
type ProsePiece =
  | {
      kind: 'words'
      text: string
      /** Where the text starts in its side, for keys that hold as decisions change. */
      at: number
      side: 'b' | 'a'
      /** Where it starts in the text as drawn (`TextDiffRange`); none for words only before has. */
      drawn?: number
      className?: string
      /** Spaces inside it are items, so a change's tint runs unbroken across them. */
      spaces?: boolean
      /** Shown to the eye only, when `said` reads it out whole. */
      hidden?: boolean
      /** The change a press on these words lights, with `decide='step'`. */
      change?: string
    }
  /**
   * Something set among the words: a change's buttons, text only a screen
   * reader hears, or the space between a change's sides, which a mark after
   * it doesn't reach past.
   */
  | { kind: 'beside' | 'said' | 'gap'; key: string; node: ReactNode }

// A word or a mark alone, which reads with the word before it.
const isMark = (token: string) => token.trim() !== '' && !/[\p{L}\p{N}]/u.test(token)

/**
 * Prose as items that flow, for `useFlow`'s `[data-diff-word]`: each word an
 * inline block, white space between kept words left as text. A mark that
 * follows a word sits in the word's item, past anything set among them, so a
 * line never starts with a full stop.
 */
function proseItems(
  pieces: readonly ProsePiece[],
  /** While after arrives: every item lands in place, since a glide every chunk would never settle. */
  held: boolean,
): ReactNode[] {
  type Token = {
    key: string
    text: string
    drawn?: number
    className?: string
    hidden?: boolean
    change?: string
  }
  type Item =
    | {
        kind: 'word'
        tokens: Token[]
        beside?: { key: string; node: ReactNode }
      }
    | {
        kind: 'space'
        text: string
        key: string
        drawn?: number
        className?: string
        spaced: boolean
      }
    | {
        kind: 'node'
        key: string
        node: ReactNode
        joins: boolean
        text: string
      }
  const items: Item[] = []
  for (const piece of pieces) {
    // A change's buttons sit in its last word's item, past the spaces after it, so they never start a line alone.
    if (piece.kind === 'beside') {
      let back = items.length - 1
      while (
        back >= 0 &&
        (items[back].kind === 'space' ||
          (items[back].kind === 'node' && (items[back] as { joins: boolean }).joins))
      )
        back--
      const word = items[back]
      if (word?.kind === 'word' && word.beside === undefined) {
        word.beside = { key: piece.key, node: piece.node }
        continue
      }
      items.push({
        kind: 'node',
        key: piece.key,
        joins: true,
        text: '',
        node: (
          <span
            key={piece.key}
            data-diff-word=''
            data-diff-key={piece.key}
            data-flow-held={held ? '' : undefined}
            className={cn(flowItemClassName, besideClassName)}
          >
            {piece.node}
          </span>
        ),
      })
      continue
    }
    if (piece.kind !== 'words') {
      items.push({
        kind: 'node',
        key: piece.key,
        node: piece.node,
        joins: piece.kind !== 'gap',
        // The space between a change's sides is white space; the rest has no text to read.
        text: piece.kind === 'gap' ? ' ' : '',
      })
      continue
    }
    let at = piece.at
    const words = wordsOf(piece.text)
    for (const [index, text] of words.entries()) {
      const token = {
        key: `${piece.side}${at}`,
        text,
        drawn: piece.drawn === undefined ? undefined : piece.drawn + at - piece.at,
        className: piece.className,
        hidden: piece.hidden,
        change: piece.change,
      }
      at += text.length
      if (text.trim() === '') {
        items.push({
          kind: 'space',
          text,
          key: token.key,
          drawn: token.drawn,
          // Only a space between two of its words takes a change's look: one at its edge would strike or tint past them.
          className:
            index === 0 || index === words.length - 1 ? undefined : piece.className,
          spaced: !!piece.spaces,
        })
        continue
      }
      // A mark joins the word before it, past anything set among the words after it.
      let back = items.length - 1
      while (
        back >= 0 &&
        items[back].kind === 'node' &&
        (items[back] as { joins: boolean }).joins
      )
        back--
      const before = items[back]
      if (isMark(text) && before?.kind === 'word') {
        before.tokens.push(token)
        continue
      }
      items.push({ kind: 'word', tokens: [token] })
    }
  }
  // A word and the marks after it, as one item that flows.
  const wordNode = (tokens: Token[], beside?: { key: string; node: ReactNode }) => {
    const key = tokens[0]?.key ?? beside!.key
    return (
      <span
        key={key}
        data-diff-word=''
        data-diff-key={key}
        data-flow-held={held ? '' : undefined}
        className={cn('inline-block whitespace-pre', flowItemClassName)}
      >
        {tokens.map((token) => (
          <span
            key={token.key}
            aria-hidden={token.hidden || undefined}
            data-diff-at={token.drawn}
            data-diff-change={token.change}
            className={cn(wordFadeClassName, token.className)}
          >
            {token.text}
          </span>
        ))}
        {beside ? (
          <span key={beside.key} className={besideClassName}>
            {beside.node}
          </span>
        ) : null}
      </span>
    )
  }
  const nodes = items.map((item) => {
    if (item.kind === 'node') return item.node
    if (item.kind === 'space') {
      return item.spaced ? (
        <span
          key={item.key}
          aria-hidden
          data-diff-word=''
          data-diff-key={item.key}
          data-flow-held={held ? '' : undefined}
          className={cn('inline-block whitespace-pre', flowItemClassName)}
        >
          <span
            data-diff-at={item.drawn}
            className={cn(wordFadeClassName, item.className)}
          >
            {item.text}
          </span>
        </span>
      ) : (
        <span key={item.key} data-diff-at={item.drawn}>
          {item.text}
        </span>
      )
    }
    return wordNode(item.tokens, item.beside)
  })
  // Each run of one direction in an isolate of its own, by its place, so prose in one direction never mounts again.
  // A run is found from its words alone: the marks and buttons after them are neutral, as in plain text.
  const runs = directionRuns(
    items.map((item) =>
      item.kind === 'word'
        ? wordTokens(item.tokens)
            .map((token) => token.text)
            .join('')
        : item.text,
    ),
  )
  const grouped: ReactNode[] = []
  let at = 0
  for (const [index, run] of runs.entries()) {
    grouped.push(...nodes.slice(at, run.start))
    const inRun = nodes.slice(run.start, run.end)
    // What sits after a run's last word, its marks and a change's buttons,
    // goes after the run, where plain text sets it: in the run, a comma at the
    // end of a Hebrew phrase in English would land between its words. A word
    // joiner keeps it on the word's line.
    const last = items[run.end - 1]
    const words = last.kind === 'word' ? wordTokens(last.tokens) : []
    const tail =
      last.kind === 'word' && (words.length < last.tokens.length || last.beside)
        ? { tokens: last.tokens.slice(words.length), beside: last.beside }
        : undefined
    if (tail) inRun[inRun.length - 1] = wordNode(words)
    grouped.push(
      <bdi key={`r${index}`} dir={run.dir} data-diff-run='' data-flow-group=''>
        {inRun}
      </bdi>,
    )
    if (tail) {
      grouped.push('\u2060')
      grouped.push(wordNode(tail.tokens, tail.beside))
    }
    at = run.end
  }
  grouped.push(...nodes.slice(at))
  return grouped
}

// A word's own tokens: the first, and those after it up to its marks.
function wordTokens<T extends { text: string }>(tokens: readonly T[]): T[] {
  let end = tokens.length
  while (end > 1 && isMark(tokens[end - 1].text)) end--
  return tokens.slice(0, end)
}

// A change's buttons after its words, on the text's line.
const besideClassName = 'ms-0.5 inline-flex translate-y-0.5 gap-px align-text-bottom'

/** An open change's sides as a screen reader hears them: one deletion and one insertion, not a word at a time. */
function SaidChange({
  removed,
  added,
  lit = false,
}: {
  removed: string
  added: string
  /** The change lit for a decision made outside the text. */
  lit?: boolean
}) {
  return (
    <span className='sr-only' aria-current={lit || undefined}>
      {removed ? <del>{removed}</del> : null}
      {removed && added ? ' ' : null}
      {added ? <ins>{added}</ins> : null}
    </span>
  )
}

/** Where an item of a split Code diff sits: its grid row, from 1, its side, and how many rows it takes. */
interface SplitSpot {
  row: number
  side: 'before' | 'after'
  span: number
}

/** A line of a change, as diff-math gives it. */
type ChangeLine = CodeDiffResult['changes'][number]['removed'][number]

/** One item of a Code diff, in the order it reads, and where a split puts it. */
type CodeDiffItem =
  | {
      kind: 'line'
      key: string
      /** The text its colours come from, and its line there. */
      from: 'before' | 'after'
      line: number
      text: string
      mark?: 'added' | 'removed'
      words?: ChangeLine['words']
      /** Its number as the code reads with the decisions made so far; none for a line that reading leaves out. */
      number?: number
      /** Its number in before, which a split shows on before's side. */
      beforeNumber?: number
      /** Before that after hasn't reached yet. */
      pending?: boolean
      /** Only a split shows it: the other side's copy of a line both sides read. */
      splitOnly?: boolean
      spot?: SplitSpot
    }
  | { kind: 'fill'; key: string; spot: SplitSpot }
  | {
      kind: 'buttons'
      key: string
      change: CodeDiffResult['changes'][number]
      spot?: SplitSpot
    }

/**
 * A Code diff's items in the order they read: each kept line, each pending
 * line, and each change's removed lines, then its added lines, then its
 * buttons while it is open. Split, each item also has its spot, and each
 * side reads as a whole file: before's on the start side and the code as
 * decided so far on the end side, so a kept line and a decided change's
 * lines show on both, the second side through a copy only the split shows.
 * The buttons sit on a row above their change, on after's side, and the
 * shorter side of a change is hatched down to the longer one, so the next
 * kept line lines up across.
 */
function codeDiffItems(
  diff: CodeDiffResult,
  resolved: Resolved,
  {
    split,
    buttons,
    startLine = 1,
  }: { split: boolean; buttons: boolean; startLine?: number },
): CodeDiffItem[] {
  const items: CodeDiffItem[] = []
  const inBefore = (line: number) => startLine - 1 + line
  let number = startLine - 1
  let row = 1
  const at = (side: SplitSpot['side'], top: number, span = 1) =>
    split ? { row: top, side, span } : undefined
  for (const entry of diff.rows) {
    if (entry.kind === 'same') {
      if (split) {
        items.push({
          kind: 'line',
          key: `k${entry.before}`,
          from: 'before',
          line: entry.before,
          text: entry.text,
          beforeNumber: inBefore(entry.before),
          splitOnly: true,
          spot: at('before', row),
        })
      }
      items.push({
        kind: 'line',
        key: `b${entry.before}`,
        from: 'after',
        line: entry.after,
        text: entry.text,
        number: ++number,
        spot: at('after', row),
      })
      row++
      continue
    }
    if (entry.kind === 'pending') {
      items.push({
        kind: 'line',
        key: `b${entry.before}`,
        from: 'before',
        line: entry.before,
        text: entry.text,
        number: ++number,
        beforeNumber: inBefore(entry.before),
        pending: true,
        spot: at('before', row),
      })
      row++
      continue
    }
    const { change } = entry
    const decided = resolved[change.id]
    const open = decided === undefined
    const top = row
    if (open && buttons) row++
    const restored: number[] = []
    for (const [index, removed] of change.removed.entries()) {
      // Accepted, it leaves the code as it reads now, and only before's side keeps it.
      const kept = decided !== 'accepted'
      if (!kept && !split) continue
      const shown = decided === 'rejected' ? ++number : undefined
      if (shown !== undefined) restored.push(shown)
      items.push({
        kind: 'line',
        key: kept ? `b${removed.number}` : `x${removed.number}`,
        from: 'before',
        line: removed.number,
        text: removed.text,
        mark: open ? 'removed' : undefined,
        words: removed.words,
        number: shown,
        beforeNumber: inBefore(removed.number),
        splitOnly: !kept || undefined,
        spot: at('before', row + index),
      })
    }
    const beforeRows = split || decided !== 'accepted' ? change.removed.length : 0
    let afterRows = 0
    if (decided === 'rejected') {
      // Rejected, the code as it reads now has before's lines back, which a split shows on after's side too.
      if (split) {
        change.removed.forEach((removed, index) =>
          items.push({
            kind: 'line',
            key: `r${removed.number}`,
            from: 'before',
            line: removed.number,
            text: removed.text,
            number: restored[index],
            splitOnly: true,
            spot: at('after', row + index),
          }),
        )
        afterRows = change.removed.length
      }
    } else {
      for (const [index, added] of change.added.entries()) {
        items.push({
          kind: 'line',
          key: `a${added.number}`,
          from: 'after',
          line: added.number,
          text: added.text,
          mark: open ? 'added' : undefined,
          words: added.words,
          number: ++number,
          spot: at('after', row + index),
        })
      }
      afterRows = change.added.length
    }
    if (split) {
      const rows = Math.max(beforeRows, afterRows)
      if (beforeRows < rows)
        items.push({
          kind: 'fill',
          key: `fb${change.id}`,
          spot: { row: row + beforeRows, side: 'before', span: rows - beforeRows },
        })
      if (afterRows < rows)
        items.push({
          kind: 'fill',
          key: `fa${change.id}`,
          spot: { row: row + afterRows, side: 'after', span: rows - afterRows },
        })
      row += rows
    }
    if (open && buttons)
      items.push({
        kind: 'buttons',
        key: `c${change.id}`,
        change,
        spot: at('after', top),
      })
  }
  return items
}

/** The width in rem from which a split shows its two sides: the `50rem` of its container queries. */
const SPLIT_FROM_REM = 50

/** About how many lines tall a change's row of buttons is. */
const BUTTONS_LINES = 1.5

/**
 * How many open changes start past the first `collapsedLines` lines, where
 * the fold hides them: counted down the rows as they show, side by side or
 * one side under the other, with each open change's buttons.
 */
function foldedChanges(
  diff: CodeDiffResult,
  resolved: Resolved,
  {
    collapsedLines,
    sideBySide,
    buttons,
  }: { collapsedLines: number; sideBySide: boolean; buttons: boolean },
) {
  let line = 0
  let folded = 0
  for (const row of diff.rows) {
    if (row.kind !== 'change') {
      line++
      continue
    }
    const { id, removed, added } = row.change
    const decided = resolved[id]
    const open = decided === undefined
    // Side by side the buttons sit above the change, and before keeps its lines whatever was decided.
    if (open && buttons && sideBySide) line += BUTTONS_LINES
    if (open && line >= collapsedLines) folded++
    if (sideBySide)
      line += Math.max(removed.length, decided === 'rejected' ? 0 : added.length)
    else {
      if (decided !== 'accepted') line += removed.length
      if (decided !== 'rejected') line += added.length
      if (open && buttons) line += BUTTONS_LINES
    }
  }
  return folded
}

/** What Show all shows, in words, with the open changes the fold hides. */
function allWordsOf(lines: number, folded: number) {
  const all = `${integer.format(lines)} lines`
  if (folded === 0) return all
  return `${all}, ${integer.format(folded)} more ${folded === 1 ? 'change' : 'changes'}`
}

// Split once the diff is 50rem wide: two columns with a rule between, each line wrapping at its side's width with a hanging indent past its own, and before on the start side of the diff's own direction. A selection stays on the side it starts in.
const codeDiffLinesVariants = cva(
  'group/flow relative isolate grid w-max min-w-full font-mono',
  {
    variants: {
      layout: {
        unified: '',
        split:
          "@min-[50rem]/diff:w-full @min-[50rem]/diff:grid-cols-2 @min-[50rem]/diff:[--code-wrap:pre-wrap] @min-[50rem]/diff:[--code-break:anywhere] @min-[50rem]/diff:[--code-hang:1] @min-[50rem]/diff:data-[selecting=before]:*:data-[diff-side=after]:select-none @min-[50rem]/diff:data-[selecting=after]:*:data-[diff-side=before]:select-none @min-[50rem]/diff:before:absolute @min-[50rem]/diff:before:inset-y-0 @min-[50rem]/diff:before:start-1/2 @min-[50rem]/diff:before:z-1 @min-[50rem]/diff:before:w-px @min-[50rem]/diff:before:bg-line @min-[50rem]/diff:before:content-[''] forced-colors:before:bg-[CanvasText]",
      },
    },
    defaultVariants: { layout: 'unified' },
  },
)

// An item placed on its side once split, before in the second column in right to left; a leaving copy (inert) sits where it was seen instead.
const splitItemClassName =
  '@min-[50rem]/diff:[&:not([inert])]:[grid-area:var(--diff-row)/calc(1.5+var(--diff-dir)*(var(--diff-column)-1.5))/span_var(--diff-span)/span_1]'

// A line fills its row, so its band runs as tall as the other side's line when that one wraps further.
const splitLineClassName = '@min-[50rem]/diff:grid'

// Buttons at the end of after's side, which is the left in right to left, where the room after them grows.
const splitEndClassName =
  "@min-[50rem]/diff:after:grow-[calc((1-var(--diff-dir))/2)] @min-[50rem]/diff:after:content-['']"

// What only the split shows (a kept line's before side, a change's fill) takes no room and no paint until then, so nothing mounts or fades in as the width crosses 50rem.
const splitOnlyClassName =
  'invisible absolute size-0 overflow-clip @min-[50rem]/diff:visible @min-[50rem]/diff:static @min-[50rem]/diff:size-auto @min-[50rem]/diff:overflow-visible'

// The side a change doesn't reach: hatched, and decorative, so forced colours drop it.
// A tile of soft-edged stripes, which Firefox draws as Chromium does; hard 1px stops in a repeating gradient it drew as stray lines.
const splitFillClassName =
  'bg-[linear-gradient(135deg,var(--border)_0_12%,transparent_12%_50%,var(--border)_50%_62%,transparent_62%)] bg-size-[0.5rem_0.5rem] forced-colors:bg-none'

/** An item's spot as the CSS variables its placement reads. */
function spotStyle(spot: SplitSpot | undefined): CSSProperties | undefined {
  if (spot === undefined) return undefined
  return {
    '--diff-row': spot.row,
    '--diff-column': spot.side === 'before' ? 1 : 2,
    '--diff-span': spot.span,
  } as CSSProperties
}

/**
 * A Code diff's lines, in the box they scroll in, with each open change's
 * Accept and Reject under it, folded past `collapsedLines` with Show all:
 * everything under a Code diff's header, wherever its review is held.
 */
function CodeDiffLines({
  diff,
  resolved,
  readOnly,
  names,
  onDecide,
  before,
  after,
  complete,
  language,
  title,
  lineNumbers,
  startLine,
  collapsedLines,
  expanded: expandedProp,
  defaultExpanded = false,
  onExpandedChange,
  layout = 'unified',
  root,
}: {
  diff: CodeDiffResult
  resolved: Resolved
  readOnly: boolean
  /** What each change is called, by id, as the diff reads with `resolved`. */
  names: ReadonlyMap<string, string>
  onDecide: (id: string, resolution: Resolution, event: Event) => void
  before: string
  after: string
  complete: boolean
  language: CodeLanguage
  title?: string
  lineNumbers: boolean
  startLine: number
  collapsedLines?: number
  expanded?: boolean
  defaultExpanded?: boolean
  onExpandedChange?: (expanded: boolean) => void
  layout?: 'unified' | 'split'
  /** What scrolls back into view as the lines fold. */
  root: HTMLElement | null
}) {
  const scrollerId = useId()
  const [expanded, setExpanded] = useControllable(
    expandedProp,
    defaultExpanded,
    onExpandedChange,
  )
  const beforeTokens = useCodeTokens(before, language)
  const afterTokens = useCodeTokens(after, language)
  const { frame, row } = useFlow<HTMLDivElement, HTMLElement>(
    '[data-diff-row]',
    'data-diff-key',
  )
  const rowRef = useMemo(() => mergeRefs(row, markMounted), [row])
  const name = title ?? languageName(language)
  // The most lines the gutter can count: every kept line, and the longer side of each change.
  const mostLines = diff.rows.reduce(
    (lines, row) =>
      lines +
      (row.kind === 'change'
        ? Math.max(row.change.removed.length, row.change.added.length)
        : 1),
    0,
  )
  // Every line it can show at once: each kept line, and both sides of each change.
  const allLines = diff.rows.reduce(
    (lines, row) =>
      lines +
      (row.kind === 'change' ? row.change.removed.length + row.change.added.length : 1),
    0,
  )
  const toggle = () => {
    if (expanded && root) bringTopBack(root)
    setExpanded(!expanded)
  }
  const split = layout === 'split'
  const narrow = useNarrowerThan(split ? root : null, SPLIT_FROM_REM)
  const sideBySide = split && !narrow
  const placed = (spot: SplitSpot | undefined) => ({
    'data-diff-side': spot?.side,
    style: spotStyle(spot),
  })
  const items = codeDiffItems(diff, resolved, { split, buttons: !readOnly, startLine })
  // A new file rejected or a deleted one accepted leaves no line to show, unless a split keeps before's.
  const gone =
    diff.changes.length > 0 &&
    items.every(
      (item) => item.kind === 'fill' || (item.kind === 'line' && item.splitOnly),
    )
  const collapsible = collapses(allLines, collapsedLines) && !(gone && !sideBySide)
  const lines = items.map((item) => {
    if (item.kind === 'fill') {
      return (
        <div
          key={item.key}
          aria-hidden
          data-diff-row=''
          data-diff-key={item.key}
          data-flow-held={complete ? undefined : ''}
          {...placed(item.spot)}
          className={cn(
            flowItemClassName,
            splitItemClassName,
            splitOnlyClassName,
            splitFillClassName,
          )}
        />
      )
    }
    if (item.kind === 'buttons') {
      const { change } = item
      return (
        // Unified, under the change in a row of its own, so the buttons never cover the code they decide; split, on a row above it, on after's side.
        <div
          key={item.key}
          data-diff-row=''
          data-diff-key={item.key}
          data-flow-held={complete ? undefined : ''}
          {...placed(item.spot)}
          className={cn(
            flowItemClassName,
            'flex justify-end',
            split && [splitItemClassName, splitEndClassName],
          )}
        >
          <div className='sticky end-0 flex gap-0.5 px-1.5 py-1 font-sans'>
            <ChangeButtons
              id={change.id}
              name={names.get(change.id) ?? change.id}
              disabled={diff.growing.includes(change.id)}
              onDecide={(resolution, event) => onDecide(change.id, resolution, event)}
            />
          </div>
        </div>
      )
    }
    const tokens = item.pending
      ? undefined
      : (item.from === 'before' ? beforeTokens : afterTokens)[item.line - 1]
    // A line both layouts show whose number differs between them: as the code reads now, and in before once split.
    const both =
      split &&
      !item.splitOnly &&
      item.beforeNumber !== undefined &&
      item.beforeNumber !== item.number
    return (
      <div
        key={item.key}
        data-diff-row=''
        data-diff-key={item.key}
        data-flow-held={complete ? undefined : ''}
        data-pending={item.pending ? '' : undefined}
        aria-hidden={item.splitOnly || undefined}
        {...placed(item.spot)}
        className={cn(
          flowItemClassName,
          split && [splitItemClassName, splitLineClassName],
          item.splitOnly && splitOnlyClassName,
        )}
      >
        <CodeLine
          number={item.splitOnly ? undefined : item.number}
          gutter={
            item.splitOnly ? (
              (item.beforeNumber ?? item.number)
            ) : both ? (
              <>
                <span className='@min-[50rem]/diff:hidden'>{item.number}</span>
                <span className='hidden @min-[50rem]/diff:inline'>
                  {item.beforeNumber}
                </span>
              </>
            ) : undefined
          }
          mark={item.mark}
          tokens={tokens ?? (item.text ? [{ content: item.text }] : [])}
          words={item.words}
          lineNumbers={lineNumbers}
          signs
          className={cn(lineFadeClassName, item.pending && pendingLineClassName)}
        />
      </div>
    )
  })
  return (
    <>
      {diff.changes.length === 0 && complete ? (
        <p className='text-muted-foreground p-(--surface-padding) text-sm'>No changes</p>
      ) : (
        // The split's direction, read around the scroller, which is always left to right.
        <div className='contents [--diff-dir:var(--dir)]'>
          <CodeScroller
            id={scrollerId}
            label={`${name} changes`}
            collapsed={collapsible && !expanded}
            collapsedLines={collapsible ? collapsedLines : undefined}
            className='bg-muted/50'
          >
            <div
              ref={frame}
              data-arriving={complete ? undefined : ''}
              className={cn(
                frameClassName,
                'w-max min-w-full',
                layout === 'split' && '@min-[50rem]/diff:w-full',
              )}
            >
              <code
                ref={rowRef}
                data-slot='code-lines'
                className={codeDiffLinesVariants({ layout })}
                onPointerDown={
                  layout === 'split'
                    ? (event) => {
                        // The side a selection starts in, so it never takes in the other's lines.
                        const side = (event.target as Element)
                          .closest('[data-diff-side]')
                          ?.getAttribute('data-diff-side')
                        if (side) event.currentTarget.dataset.selecting = side
                        else delete event.currentTarget.dataset.selecting
                      }
                    : undefined
                }
                style={
                  {
                    '--code-gutter': gutterWidth(Math.max(startLine - 1 + mostLines, 1)),
                  } as CSSProperties
                }
              >
                {lines}
                {gone ? (
                  <div
                    data-diff-row=''
                    data-diff-key='gone'
                    className={cn(
                      flowItemClassName,
                      'text-muted-foreground px-(--surface-padding) font-sans text-sm',
                      items.length > 0 && '@min-[50rem]/diff:hidden',
                    )}
                  >
                    {before === '' ? 'Not added' : 'Deleted'}
                  </div>
                ) : null}
              </code>
            </div>
          </CodeScroller>
        </div>
      )}
      {collapsible ? (
        <CodeFoldButton
          expanded={expanded}
          all={allWordsOf(
            allLines,
            foldedChanges(diff, resolved, {
              collapsedLines: collapsedLines ?? 0,
              sideBySide,
              buttons: !readOnly,
            }),
          )}
          controls={scrollerId}
          file={title}
          onToggle={toggle}
        />
      ) : null}
    </>
  )
}

/** `onResolvedChange`, then each decision it lets through said as `decisionWords` reads it. */
function saying(
  onResolvedChange: (resolved: Resolved, details: DiffReviewDetails) => void,
  namesOf: (resolved: Resolved) => ReadonlyMap<string, string>,
  whole = false,
) {
  return (resolved: Resolved, details: DiffReviewDetails) => {
    onResolvedChange(resolved, details)
    if (!details.canceled) announce(decisionWords(details, namesOf(resolved), whole))
  }
}

function CodeDiff({
  before,
  after,
  complete = true,
  language,
  title,
  lineNumbers = true,
  startLine = 1,
  collapsedLines,
  expanded,
  defaultExpanded,
  onExpandedChange,
  resolved,
  defaultResolved,
  onResolvedChange,
  layout = 'unified',
  className,
  ref,
  ...props
}: DiffProps & {
  language: CodeLanguage
  /** `split` shows before beside after once the diff is 50rem wide, and unified lines when narrower. */
  layout?: 'unified' | 'split'
  /** A file name, such as `invoice.ts`. Without one, the header names the language. */
  title?: string
  lineNumbers?: boolean
  /** The number of `before`'s first line, when it is a part of a file. */
  startLine?: number
  /** Past this many lines, it shows these first and a button that shows them all. */
  collapsedLines?: number
  expanded?: boolean
  defaultExpanded?: boolean
  onExpandedChange?: (expanded: boolean) => void
}) {
  const diff = useMemo(
    () => diffCode(before, after, { complete }),
    [before, after, complete],
  )
  const ids = useMemo(() => diff.changes.map((change) => change.id), [diff])
  const namesOf = useCallback(
    (resolved: Resolved) => codeChangeNames(diff, resolved, { startLine, file: title }),
    [diff, startLine, title],
  )
  const { review, root, rootRef } = useReview(
    {
      resolved,
      defaultResolved,
      onResolvedChange: onResolvedChange && saying(onResolvedChange, namesOf),
      complete,
    },
    ids,
    diff.growing,
    namesOf,
    ref,
  )
  const name = title ?? languageName(language)

  return usePart(
    review,
    'root',
    {},
    {
      ...props,
      ref: rootRef,
      tabIndex: -1,
      'aria-label': `Changes to ${name}`,
      className: cn(
        codeCardClassName,
        '@container/diff',
        reviewFocusClassName,
        className,
      ),
      children: ({ resolved, readOnly }: { resolved: Resolved; readOnly: boolean }) => {
        const open = ids.filter((id) => resolved[id] === undefined)
        return (
          <>
            <CodeDiffHeader
              title={title}
              language={language}
              counts={openLines(diff, resolved)}
            >
              {readOnly || open.length < 2 ? null : (
                // Below a phone's width the buttons take a row of their own, so the file keeps its name.
                <DecideAll
                  words={allWords}
                  names={allNames(open.length)}
                  disabled={!complete}
                  onAll={(resolution, event) => decideAll(review.api, resolution, event)}
                  className='@max-sm/diff:basis-full @max-sm/diff:justify-end'
                />
              )}
            </CodeDiffHeader>
            <CodeDiffLines
              diff={diff}
              resolved={resolved}
              readOnly={readOnly}
              names={namesOf(resolved)}
              onDecide={(id, resolution, event) =>
                resolution === 'accepted'
                  ? review.api.accept(id, event)
                  : review.api.reject(id, event)
              }
              before={before}
              after={after}
              complete={complete}
              language={language}
              title={title}
              lineNumbers={lineNumbers}
              startLine={startLine}
              collapsedLines={collapsedLines}
              expanded={expanded}
              defaultExpanded={defaultExpanded}
              onExpandedChange={onExpandedChange}
              layout={layout}
              root={root}
            />
          </>
        )
      },
    },
  )
}

/** How a Text diff's changes are decided: each where it sits, one at a time from a bar of the caller's (`step`), or all at once as one rewrite. */
type TextDiffDecide = 'each' | 'step' | 'whole'

type TextDiffRootProps = DiffProps & {
  /** What a screen reader calls the changes. */
  label?: string
  /** Whether each change is decided where it sits, one at a time from a bar of the caller's, or every change at once from the foot, as one rewrite. */
  decide?: TextDiffDecide
  /** Accept's name when `decide` is `'whole'`, such as "Accept the rewrite of the intro": an agent's Accept all asks the person with it. */
  acceptLabel?: string
  /** Why the rewrite can't be decided yet with `decide='whole'`, such as "Wait for the reply to finish": the foot says it, and Reject and Accept are off while it's given. */
  waiting?: string
  /** The change lit for a decision made outside the text, with `decide='step'`. */
  current?: string | null
  defaultCurrent?: string | null
  onCurrentChange?: DiffReviewOptions['onCurrentChange']
  /** Rewritten sentences showing their original, struck, beside the new one. */
  originals?: readonly string[]
  defaultOriginals?: readonly string[]
  onOriginalsChange?: (originals: readonly string[]) => void
  /** A part of the text tinted under its words, such as the part being asked about. */
  mark?: TextDiffRange | null
  children?: ReactNode
}

/**
 * A part of a Text diff's text, in characters of the text as drawn: the
 * passage as it now reads, `after` with each rejected change's original,
 * then what still waits of `before`. A word an open change strikes out has
 * no place in it. A decision moves what comes after it, so a held `mark` is
 * set again by its owner.
 */
type TextDiffRange = TextRange

type TextDiffFootProps = Omit<ComponentProps<'div'>, 'className' | 'children'> & {
  /** What the foot shows first when `decide` is `'whole'`, such as who wrote the rewrite. */
  start?: ReactNode
  /** Accept's name when `decide` is `'whole'`; the root's `acceptLabel` by default. */
  acceptLabel?: string
  /** Reject's name when `decide` is `'whole'`. */
  rejectLabel?: string
  className?: string
}

type TextDiffProps =
  | (Omit<TextDiffRootProps, 'children'> &
      Pick<TextDiffFootProps, 'start' | 'rejectLabel'> & { format?: undefined })
  | TextDiffMarkdownProps

interface TextDiffMarkdownProps
  extends
    Pick<
      TextDiffRootProps,
      'resolved' | 'defaultResolved' | 'onResolvedChange' | 'acceptLabel' | 'waiting'
    >,
    Pick<TextDiffFootProps, 'start' | 'rejectLabel'> {
  /** Reads before and after as Markdown and draws after rendered. */
  format: 'markdown'
  /** Every change at once from the foot, as one rewrite. Left out, it is read only. */
  decide?: 'whole'
  before: string
  after: string
  /** Whether after has all arrived. */
  complete?: boolean
  /** What a screen reader calls the changes. */
  label?: string
  /** The level a `#` heading takes on the page, as the Markdown's. */
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6
  /** The text's size, as the Markdown's. */
  size?: ComponentProps<typeof Markdown>['size']
  className?: string
}

/** What a bar of the caller's reads inside `TextDiffRoot`, with `useTextDiff`. */
interface TextDiffState {
  /** The changes, each with its `shape`. */
  diff: TextDiffResult
  /** Every change's id, in order. */
  ids: readonly string[]
  /** The changes not decided yet, in order. */
  open: readonly string[]
  /** The change lit for a decision made outside the text: null only once none is open. */
  current: string | null
  /** What each change is called: "change 2 of 3". */
  names: ReadonlyMap<string, string>
  /** Open rewritten sentences showing their original. */
  originals: readonly string[]
  complete: boolean
  /** Where `selection` lies in the text as drawn, without white space at its edges: null when it selects nothing or reaches past the text. */
  rangeOf: (selection: Selection) => TextDiffRange | null
  /** `accept`, `reject`, `acceptAll`, `rejectAll`, `next`, `previous` and `show`, each taking the press's event, and `showOriginal` and `hideOriginal`. */
  review: ReturnType<typeof useReview>['review']['api'] & {
    showOriginal: (id: string) => void
    hideOriginal: (id: string) => void
  }
}

/** What the parts read beside it: the review itself and how it is decided. */
interface TextDiffParts {
  primitive: ReturnType<typeof useReview>['review']
  resolved: Resolved
  readOnly: boolean
  decide: TextDiffDecide
  acceptLabel: string
  waiting: string | undefined
  mark: TextDiffRange | null
  /** The passage's text, which `rangeOf` reads. */
  content: RefObject<HTMLElement | null>
}

const TextDiffContext = createContext<TextDiffState | null>(null)
const TextDiffPartsContext = createContext<TextDiffParts | null>(null)

/** The Text diff around it, for a bar of the caller's inside `TextDiffRoot`. */
function useTextDiff(): TextDiffState {
  const context = use(TextDiffContext)
  if (context === null) throw new Error('useTextDiff needs a TextDiffRoot around it')
  return context
}

function useTextDiffParts() {
  const parts = use(TextDiffPartsContext)
  if (parts === null) throw new Error('A Text diff part needs a TextDiffRoot around it')
  return { ...useTextDiff(), ...parts }
}

/**
 * A Text diff's review, with nothing drawn but its group: the text and the
 * foot are `TextDiffText` and `TextDiffFoot` inside it, or a bar of the
 * caller's in the foot's place, reading `useTextDiff`.
 */
function TextDiffRoot({
  before,
  after,
  complete = true,
  label = 'Suggested changes',
  decide = 'each',
  acceptLabel = 'Accept the rewrite',
  waiting,
  resolved,
  defaultResolved,
  onResolvedChange,
  current,
  defaultCurrent,
  onCurrentChange,
  originals: originalsProp,
  defaultOriginals = NO_ORIGINALS,
  onOriginalsChange,
  mark = null,
  className,
  children,
  ref,
  ...props
}: TextDiffRootProps) {
  const whole = decide === 'whole'
  const diff = useMemo(
    () => diffText(before, after, { complete }),
    [before, after, complete],
  )
  const content = useRef<HTMLElement>(null)
  const ids = useMemo(() => diff.changes.map((change) => change.id), [diff])
  const namesOf = useCallback(() => textChangeNames(ids), [ids])
  const [originals, setOriginals] = useControllable(
    originalsProp,
    defaultOriginals,
    onOriginalsChange,
  )
  const { review, rootRef } = useReview(
    {
      resolved,
      defaultResolved,
      onResolvedChange: onResolvedChange && saying(onResolvedChange, namesOf, whole),
      // Off for an agent too while it waits.
      complete: complete && !(whole && waiting !== undefined),
      whole,
      current,
      defaultCurrent,
      // Where a person moved the lit change, they hear where it went and what it does; landing is the caller's to announce.
      onCurrentChange: (next, details) => {
        onCurrentChange?.(next, details)
        if (details.canceled || next === null || details.reason === 'imperative') return
        const change = diff.changes.find((one) => one.id === next)
        if (change) announce(litWords(change, namesOf().get(next) ?? 'change'))
      },
    },
    ids,
    diff.growing,
    namesOf,
    ref,
  )

  // Stepping, a change is lit whenever one is open: the first once after lands, or once decisions are taken back.
  useLayoutEffect(() => {
    if (decide !== 'step' || !complete) return
    const lit = review.instance.get().current
    const open = review.api.open()
    if (lit !== null && open.includes(lit)) return
    const [first] = open
    if (first !== undefined) review.api.show(first)
  })

  return usePart(
    review,
    'root',
    {},
    {
      ...props,
      ref: rootRef,
      tabIndex: -1,
      'aria-label': label,
      // An agent's acceptAll or rejectAll decides the whole rewrite, so the person is asked, as Accept's own press asks.
      ...(whole && onResolvedChange
        ? { 'data-agent-confirm': `${acceptLabel} or reject it?` }
        : {}),
      className: cn(
        'flex min-w-0 flex-col gap-3 rounded-(--surface-radius)',
        reviewFocusClassName,
        className,
      ),
      children: (state: DiffReviewRootState) => {
        const open = ids.filter((id) => state.resolved[id] === undefined)
        // A decided sentence shows its side alone, so only open ones count.
        const shown = originals.filter((id) => open.includes(id))
        return (
          <TextDiffPartsContext
            value={{
              primitive: review,
              resolved: state.resolved,
              readOnly: state.readOnly,
              decide,
              acceptLabel,
              waiting,
              mark,
              content,
            }}
          >
            <TextDiffContext
              value={{
                diff,
                ids,
                open,
                current: state.current,
                names: namesOf(),
                originals: shown,
                complete,
                rangeOf: (selection) =>
                  content.current
                    ? rangeIn(
                        content.current,
                        drawnText(diff, state.resolved, complete),
                        selection,
                      )
                    : null,
                review: {
                  ...review.api,
                  showOriginal: (id) => {
                    if (open.includes(id) && !shown.includes(id))
                      setOriginals([...shown, id])
                  },
                  hideOriginal: (id) => {
                    if (shown.includes(id))
                      setOriginals(shown.filter((other) => other !== id))
                  },
                },
              }}
            >
              {children}
            </TextDiffContext>
          </TextDiffPartsContext>
        )
      },
    },
  )
}

const NO_ORIGINALS: readonly string[] = []

/** Show original for a rewritten sentence, beside its Reject and Accept. */
function OriginalToggle({
  name,
  pressed,
  onPressedChange,
}: {
  name: string
  pressed: boolean
  onPressedChange: (pressed: boolean) => void
}) {
  return (
    <Toggle
      size='icon-xs'
      aria-label={`Show changes in ${name}`}
      pressed={pressed}
      onPressedChange={(next) => onPressedChange(next)}
    >
      <ToggleIcon
        pressedIcon={
          <IconPlaceholder
            lucide='EyeOffIcon'
            tabler='IconEyeOff'
            hugeicons='ViewOffSlashIcon'
            phosphor='EyeSlashIcon'
            remixicon='RiEyeOffLine'
            aria-hidden
          />
        }
      >
        <IconPlaceholder
          lucide='EyeIcon'
          tabler='IconEye'
          hugeicons='ViewIcon'
          phosphor='EyeIcon'
          remixicon='RiEyeLine'
          aria-hidden
        />
      </ToggleIcon>
    </Toggle>
  )
}

const flowOptions = { across: 'fade' } as const

/** The name of the highlight that tints a Text diff's `mark`, in CSS's highlight registry. */
const MARK = 'text-diff-mark'

// The marked part, tinted and underlined under its words without touching them, so a selection made over it holds; the line marks it where the tint is faint.
const markClassName =
  '[&_*::highlight(text-diff-mark)]:bg-foreground/10 [&_*::highlight(text-diff-mark)]:[text-decoration:underline_dotted] forced-colors:[&_*::highlight(text-diff-mark)]:bg-[Highlight] forced-colors:[&_*::highlight(text-diff-mark)]:text-[HighlightText]'

/** The text as drawn: the passage as it now reads, with what still waits of before. */
function drawnText(diff: TextDiffResult, resolved: Resolved, complete: boolean): string {
  return diff.parts
    .map((part) =>
      part.kind !== 'change'
        ? part.text
        : complete && resolved[part.change.id] === 'rejected'
          ? part.change.removed
          : part.change.added,
    )
    .join('')
}

/** The pieces of text that have a place in the text as drawn, in order, with that place. */
function drawnPieces(content: HTMLElement): TextPiece[] {
  return [...content.querySelectorAll<HTMLElement>('[data-diff-at]')]
    .filter((piece) => !piece.closest('[data-leaving]'))
    .map((element) => {
      const at = Number(element.dataset.diffAt)
      return { element, at, end: at + (element.textContent?.length ?? 0) }
    })
}

/** DOM ranges over characters `start` to `end` of the text as drawn, one for each piece they reach. */
function drawnRanges(content: HTMLElement, { start, end }: TextDiffRange): Range[] {
  const ranges: Range[] = []
  for (const { element, at, end: pieceEnd } of drawnPieces(content)) {
    const from = Math.max(start, at)
    const to = Math.min(end, pieceEnd)
    const text = element.firstChild
    if (from >= to || !(text instanceof Text)) continue
    const range = content.ownerDocument.createRange()
    range.setStart(text, from - at)
    range.setEnd(text, to - at)
    ranges.push(range)
  }
  return ranges
}

/** Where `selection` lies in the text as drawn, `drawn`, without white space at its edges. */
function rangeIn(
  content: HTMLElement,
  drawn: string,
  selection: Selection,
): TextDiffRange | null {
  if (selection.rangeCount === 0 || selection.isCollapsed) return null
  const range = selection.getRangeAt(0)
  if (!content.contains(range.startContainer) || !content.contains(range.endContainer))
    return null
  return textRangeOf(range, drawnPieces(content), drawn)
}

/** Tints `mark` of the text in `content`, with CSS's highlights, so its words stay as they are. */
function useMarked(content: RefObject<HTMLElement | null>, mark: TextDiffRange | null) {
  useLayoutEffect(() => {
    const element = content.current
    if (!mark || !element || typeof CSS === 'undefined' || !('highlights' in CSS)) return
    const ranges = drawnRanges(element, mark)
    const highlight = CSS.highlights.get(MARK) ?? new Highlight()
    CSS.highlights.set(MARK, highlight)
    for (const range of ranges) highlight.add(range)
    return () => {
      for (const range of ranges) highlight.delete(range)
    }
  })
}

/**
 * The prose of a Text diff. While after arrives it shows after's words plain
 * and before past them muted, since marks would regroup as each sentence
 * ends; once complete, each change is marked, and with `decide='step'` only
 * the lit one in its colours, the others stepped back.
 */
function TextDiffText({
  className,
  ...props
}: Omit<ComponentProps<'div'>, 'className' | 'children'> & {
  className?: string
}) {
  const {
    diff,
    names,
    current,
    originals,
    complete,
    resolved,
    readOnly,
    decide,
    review,
    primitive,
    mark,
    content,
  } = useTextDiffParts()
  // A word that changes line fades rather than crossing the words between; words sit in runs of one direction.
  const { frame, row } = useFlow<HTMLDivElement, HTMLDivElement>(
    '[data-diff-word]',
    'data-diff-key',
    flowOptions,
  )
  const rowRef = useMemo(() => mergeRefs(row, markMounted, content), [row, content])
  useMarked(row, mark)
  const step = decide === 'step'
  const pieces: ProsePiece[] = []
  let atBefore = 0
  let atAfter = 0
  // Where each piece starts in the text as drawn: after's, then before's still to come.
  let drawn = 0
  for (const part of diff.parts) {
    if (part.kind === 'same') {
      pieces.push({
        kind: 'words',
        text: part.text,
        at: atBefore,
        side: 'b',
        drawn,
      })
      atBefore += part.text.length
      atAfter += part.text.length
      drawn += part.text.length
      continue
    }
    if (part.kind === 'pending') {
      pieces.push({
        kind: 'words',
        text: part.text,
        at: atBefore,
        side: 'b',
        drawn,
        className: 'text-muted-foreground',
      })
      atBefore += part.text.length
      drawn += part.text.length
      continue
    }
    const { change } = part
    const decided = resolved[change.id]
    const addedAt = drawn
    drawn += (complete && decided === 'rejected' ? change.removed : change.added).length
    if (!complete) {
      pieces.push({
        kind: 'words',
        text: change.added,
        at: atAfter,
        side: 'a',
        drawn: addedAt,
      })
      atBefore += change.removed.length
      atAfter += change.added.length
      continue
    }
    const open = decided === undefined
    const lit = !step || current === change.id
    const sentence = open && change.shape === 'sentence' && decide !== 'whole'
    // A rewritten sentence shows only the new one until its original is asked for; decided as one, the person sees what goes.
    const folded = sentence && !originals.includes(change.id)
    // Beside its own Reject and Accept, a sentence's original comes after them, so showing it never moves them.
    const originalLast = sentence && decide === 'each' && !readOnly
    const pressable = open && step && !readOnly ? change.id : undefined
    const removed: ProsePiece = {
      kind: 'words',
      text: change.removed,
      at: atBefore,
      side: 'b',
      drawn: decided === 'rejected' ? addedAt : undefined,
      className: open
        ? lit
          ? cn(removedWordClassName, step && litClassName)
          : removedQuietClassName
        : undefined,
      spaces: true,
      hidden: open,
      change: pressable,
    }
    if (open) {
      pieces.push({
        kind: 'said',
        key: `s${change.id}`,
        node: (
          <SaidChange
            key={`s${change.id}`}
            removed={change.removed}
            added={change.added}
            lit={step && lit}
          />
        ),
      })
    }
    if (decided !== 'accepted' && !folded && !originalLast) pieces.push(removed)
    if (open && change.removed && change.added && !folded && !originalLast) {
      pieces.push({ kind: 'gap', key: `g${change.id}`, node: ' ' })
    }
    if (decided !== 'rejected') {
      pieces.push({
        kind: 'words',
        text: change.added,
        at: atAfter,
        side: 'a',
        drawn: addedAt,
        className: open
          ? lit
            ? cn(addedWordClassName, step && litClassName)
            : addedQuietClassName
          : undefined,
        spaces: true,
        hidden: open,
        change: pressable,
      })
    }
    if (open && !readOnly && decide === 'each') {
      const name = names.get(change.id) ?? change.id
      pieces.push({
        kind: 'beside',
        key: `c${change.id}`,
        node: (
          <>
            {sentence ? (
              <OriginalToggle
                name={name}
                pressed={!folded}
                onPressedChange={(show) =>
                  show ? review.showOriginal(change.id) : review.hideOriginal(change.id)
                }
              />
            ) : null}
            <ChangeButtons
              id={change.id}
              name={name}
              compact
              disabled={false}
              onDecide={(resolution, event) =>
                resolution === 'accepted'
                  ? review.accept(change.id, event)
                  : review.reject(change.id, event)
              }
            />
          </>
        ),
      })
    }
    if (originalLast && !folded) {
      pieces.push({ kind: 'gap', key: `g${change.id}`, node: ' ' })
      pieces.push(removed)
    }
    atBefore += change.removed.length
    atAfter += change.added.length
  }
  return (
    <div
      {...props}
      ref={frame}
      data-arriving={complete ? undefined : ''}
      className={cn(frameClassName, className)}
    >
      {usePart(
        primitive,
        'content',
        {},
        {
          ref: rowRef,
          // Room for the buttons beside each change; decided elsewhere, the words sit on the lines of the page around them.
          className: cn(
            'group/flow relative isolate text-sm whitespace-pre-wrap',
            markClassName,
            decide === 'each' ? 'leading-7' : 'leading-[inherit]',
          ),
          children: proseItems(pieces, !complete),
        },
      )}
    </div>
  )
}

/** The foot under a Text diff: how many changes are open, and Accept all and Reject all, or the rewrite's Reject and Accept. */
function TextDiffFoot({
  start,
  acceptLabel,
  rejectLabel = 'Reject the rewrite',
  className,
  ...props
}: TextDiffFootProps) {
  const { ids, open, complete, resolved, readOnly, decide, waiting, review, ...parts } =
    useTextDiffParts()
  const accept = acceptLabel ?? parts.acceptLabel
  const whole = decide === 'whole'
  const onAll = (resolution: Resolution, event: Event) =>
    decideAll(review, resolution, event)
  // Kept while after arrives, so the foot doesn't leave and come back as the first change forms.
  if (readOnly || (ids.length === 0 && complete)) return null
  return (
    <div
      {...props}
      className={cn(
        'flex flex-wrap items-center gap-2 border-t border-line pt-2',
        !whole && 'justify-between',
        className,
      )}
    >
      {whole ? (
        // Reject and Accept keep its row while it has room for a few words, and take a row of their own below that.
        <div className='flex min-w-0 flex-1 basis-48 flex-wrap items-center gap-x-2 gap-y-0.5'>
          {start === undefined ? null : (
            <span className='flex min-w-0 items-center gap-1.5 text-xs font-medium [&_svg]:size-4 [&_svg]:shrink-0'>
              {start}
            </span>
          )}
          {waiting !== undefined && complete && open.length > 0 ? (
            <span dir='auto' className='text-muted-foreground min-w-0 text-xs'>
              {waiting}
            </span>
          ) : (
            <ReviewStatus
              open={open.length}
              total={ids.length}
              complete={complete}
              whole={open.length > 0 ? 'open' : (resolved[ids[0]] ?? 'open')}
            />
          )}
        </div>
      ) : (
        <ReviewStatus open={open.length} total={ids.length} complete={complete} />
      )}
      {whole ? (
        open.length > 0 || !complete ? (
          <DecideAll
            words={{ reject: 'Reject', accept: 'Accept' }}
            names={{ reject: rejectLabel, accept }}
            confirm={`${accept}?`}
            primary
            disabled={!complete || waiting !== undefined}
            onAll={onAll}
            className='ms-auto'
          />
        ) : null
      ) : (
        <TextDiffDecideAll />
      )}
    </div>
  )
}

/*
 * A step bar's parts, for a bar of the caller's under the text with
 * `decide='step'`: they act on the lit change, and on every open one.
 */

type StepButtonProps = Omit<
  ComponentProps<typeof Button>,
  'children' | 'onClick' | 'disabled' | 'aria-label'
>

/** Lights the open change before the lit one; disabled when none is before it. */
function TextDiffPrevious(props: StepButtonProps) {
  return <StepButton {...props} way={-1} />
}

/** Lights the open change after the lit one; disabled when none is after it. */
function TextDiffNext(props: StepButtonProps) {
  return <StepButton {...props} way={1} />
}

function StepButton({ way, ...props }: StepButtonProps & { way: -1 | 1 }) {
  const { ids, open, current, complete, review } = useTextDiff()
  const at = current === null ? -1 : ids.indexOf(current)
  const there = open.some((id) =>
    way === 1 ? ids.indexOf(id) > at : ids.indexOf(id) < at,
  )
  return (
    <Button
      variant='ghost'
      size='icon-sm'
      {...props}
      aria-label={way === 1 ? 'Next change' : 'Previous change'}
      data-text-diff-next={way === 1 ? '' : undefined}
      data-text-diff-previous={way === 1 ? undefined : ''}
      focusableWhenDisabled
      disabled={!complete || current === null || !there}
      onClick={(event) =>
        way === 1 ? review.next(event.nativeEvent) : review.previous(event.nativeEvent)
      }
    >
      {way === 1 ? (
        <IconPlaceholder
          lucide='ChevronDownIcon'
          tabler='IconChevronDown'
          hugeicons='ArrowDown01Icon'
          phosphor='CaretDownIcon'
          remixicon='RiArrowDownSLine'
          aria-hidden
        />
      ) : (
        <IconPlaceholder
          lucide='ChevronUpIcon'
          tabler='IconChevronUp'
          hugeicons='ArrowUp01Icon'
          phosphor='CaretUpIcon'
          remixicon='RiArrowUpSLine'
          aria-hidden
        />
      )}
    </Button>
  )
}

/** Where the lit change is among them all: "Change 2 of 4". */
function TextDiffPosition({
  className,
  ...props
}: Omit<ComponentProps<'span'>, 'className' | 'children'> & {
  className?: string
}) {
  const { ids, current } = useTextDiff()
  if (current === null) return null
  return (
    <span
      {...props}
      data-text-diff-position=''
      className={cn('shrink-0 font-medium tabular-nums', className)}
    >
      Change {integer.format(ids.indexOf(current) + 1)} of {integer.format(ids.length)}
    </span>
  )
}

/** Rejects the lit change, named after it: "Reject change 2 of 4". */
function TextDiffReject(props: StepButtonProps) {
  return <DecideLit {...props} resolution='rejected' />
}

/** Accepts the lit change, named after it: "Accept change 2 of 4". */
function TextDiffAccept(props: StepButtonProps) {
  return <DecideLit {...props} resolution='accepted' />
}

function DecideLit({
  resolution,
  ...props
}: StepButtonProps & { resolution: Resolution }) {
  const { current, names, complete, readOnly, review } = useTextDiffParts()
  const accept = resolution === 'accepted'
  const word = accept ? 'Accept' : 'Reject'
  return (
    <Button
      variant={accept ? 'default' : 'ghost'}
      size='sm'
      {...props}
      aria-label={`${word} ${current === null ? 'change' : (names.get(current) ?? 'change')}`}
      data-text-diff-accept={accept ? '' : undefined}
      data-text-diff-reject={accept ? undefined : ''}
      focusableWhenDisabled
      disabled={current === null || !complete || readOnly}
      onClick={(event) => {
        if (current === null) return
        if (accept) review.accept(current, event.nativeEvent)
        else review.reject(current, event.nativeEvent)
      }}
    >
      {word}
    </Button>
  )
}

/**
 * Shows a rewritten sentence's original, struck, beside the new one, while
 * the lit change is one. It keeps its room while another change is lit, so
 * a bar that wraps never moves its buttons as the changes are stepped through.
 */
function TextDiffShowChanges({
  className,
  ...props
}: Omit<ComponentProps<'label'>, 'className' | 'children'> & {
  className?: string
}) {
  const { diff, current, names, originals, review } = useTextDiff()
  const change = diff.changes.find((one) => one.id === current)
  const sentence = change?.shape === 'sentence' ? change : undefined
  // Its room, the small Switch's size, kept while another change is lit.
  if (!sentence)
    return (
      <span
        aria-hidden
        data-text-diff-show-changes=''
        className={cn('invisible flex shrink-0 items-center gap-2', className)}
      >
        <span className='h-4 w-7' />
        Show changes
      </span>
    )
  return (
    <label
      {...props}
      data-text-diff-show-changes=''
      className={cn('flex shrink-0 items-center gap-2', className)}
    >
      <Switch
        size='sm'
        aria-label={`Show changes in ${names.get(sentence.id) ?? 'change'}`}
        checked={originals.includes(sentence.id)}
        onCheckedChange={(show) =>
          show ? review.showOriginal(sentence.id) : review.hideOriginal(sentence.id)
        }
      />
      Show changes
    </label>
  )
}

/** Reject all and Accept all, named with how many they decide, while more than one change is open. */
function TextDiffDecideAll(
  props: Omit<ComponentProps<'div'>, 'className' | 'children'> & {
    className?: string
  },
) {
  const { open, complete, readOnly, review } = useTextDiffParts()
  if (readOnly || open.length < 2) return null
  return (
    <DecideAll
      {...props}
      data-text-diff-decide-all=''
      words={allWords}
      names={allNames(open.length)}
      disabled={!complete}
      onAll={(resolution, event) => decideAll(review, resolution, event)}
    />
  )
}

/** A Text diff whole: its text and its foot, or its Markdown drawn rendered with its changes marked. */
function TextDiff(props: TextDiffProps) {
  if (props.format === 'markdown') return <MarkdownTextDiff {...props} />
  const { start, rejectLabel, ...rest } = props
  return (
    <TextDiffRoot {...rest}>
      <TextDiffText />
      <TextDiffFoot start={start} rejectLabel={rejectLabel} />
    </TextDiffRoot>
  )
}

/** A letter or a number: a space parts removed words from one. */
const wordEdge = /[\p{L}\p{N}]/u

const addedSpan = { className: addedWordClassName, element: 'ins' } as const
const removedSpan = { className: removedWordClassName, element: 'del' } as const

/** A stretch of prose's changes as Markdown's spans and marks. */
function proseChanges(part: Extract<MarkdownDrawnPart, { kind: 'markdown' }>) {
  const { source } = part
  return {
    spans: [
      ...part.added.map((range): MarkdownSpan => ({ ...range, ...addedSpan })),
      ...part.removedLines.map((range): MarkdownSpan => ({ ...range, ...removedSpan })),
    ].sort((x, y) => x.from - y.from),
    marks: part.removedWords.map(({ at, words }): MarkdownMark => ({
      from: at,
      to: at,
      side: 'start',
      content: (
        <RemovedWords
          words={words}
          // A space parts them from a word beside them, never from punctuation that ends or starts them.
          lead={at > 0 && !/\s/.test(source[at - 1]) && wordEdge.test(words[0])}
          tail={!/^$|[\s.,;:!?)\]’”]/u.test(source[at] ?? '')}
        />
      ),
    })),
  }
}

/**
 * A Markdown text's changes, drawn rendered: words added underlined where
 * they sit, words removed struck where they were, removed blocks, such as a
 * paragraph, struck as blocks of their own, and a fenced code block that
 * changed as a Code diff where it sits. Read only, unless `decide` is
 * `'whole'`: then its foot decides them all, and it shows the side kept.
 */
function MarkdownTextDiff({
  before,
  after,
  complete = true,
  label = 'Changes',
  headingLevel,
  size,
  className,
  decide,
  resolved,
  defaultResolved,
  onResolvedChange,
  acceptLabel,
  waiting,
  start,
  rejectLabel,
}: TextDiffMarkdownProps) {
  const look = { headingLevel, size, className }
  return (
    // Without `decide` it is the review's own root, read only, so an agent finds the changes as it does the text format's.
    <TextDiffRoot
      before={before}
      after={after}
      complete={complete}
      label={label}
      className={className}
      decide={decide}
      acceptLabel={acceptLabel}
      waiting={waiting}
      resolved={resolved}
      defaultResolved={defaultResolved}
      onResolvedChange={decide && onResolvedChange}
    >
      <MarkdownChanges before={before} after={after} {...look} />
      {decide ? <TextDiffFoot start={start} rejectLabel={rejectLabel} /> : null}
    </TextDiffRoot>
  )
}

/** The changes marked where they sit, or once they are decided as one, the side that was kept. */
function MarkdownChanges({
  before,
  after,
  ...look
}: Pick<
  TextDiffMarkdownProps,
  'before' | 'after' | 'headingLevel' | 'size' | 'className'
>) {
  const { ids, open, resolved, decide, complete } = useTextDiffParts()
  const parts = useMemo(
    () =>
      drawMarkdownChanges(after, markdownChanges(before, after, { complete })).map(
        (part) => (part.kind === 'markdown' ? { ...part, ...proseChanges(part) } : part),
      ),
    [before, after, complete],
  )
  if (decide === 'whole' && ids.length > 0 && open.length === 0)
    return (
      <Markdown {...look}>{resolved[ids[0]] === 'rejected' ? before : after}</Markdown>
    )
  return parts.map((part, index) =>
    part.kind === 'markdown' ? (
      <Markdown
        {...look}
        key={index}
        spans={part.spans}
        marks={part.marks}
        streaming={index === parts.length - 1 && !complete}
      >
        {part.source}
      </Markdown>
    ) : (
      <CodeDiff
        key={index}
        language={part.language ?? 'text'}
        before={part.before}
        after={part.after}
      />
    ),
  )
}

/** Words taken out, struck where they were, set apart from the words beside them by a space. */
function RemovedWords({
  words,
  lead,
  tail,
}: {
  words: string
  lead: boolean
  tail: boolean
}) {
  return (
    <>
      {lead ? ' ' : null}
      <del className={removedWordClassName}>{words}</del>
      {tail ? ' ' : null}
    </>
  )
}

export {
  CodeDiff,
  TextDiff,
  TextDiffAccept,
  TextDiffDecideAll,
  TextDiffFoot,
  TextDiffNext,
  TextDiffPosition,
  TextDiffPrevious,
  TextDiffReject,
  TextDiffRoot,
  TextDiffShowChanges,
  TextDiffText,
  useTextDiff,
}
export {
  AcceptIcon,
  allNames,
  codeChangeNames,
  CodeDiffLines,
  codeDiffItems,
  DecideAll,
  RejectIcon,
  ReviewStatus,
}
export type {
  DiffProps,
  CodeDiffItem,
  SplitSpot,
  TextDiffDecide,
  TextDiffFootProps,
  TextDiffMarkdownProps,
  TextDiffProps,
  TextDiffRange,
  TextDiffRootProps,
  TextDiffState,
}
