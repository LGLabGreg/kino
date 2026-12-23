import {
  codeValueFrom,
  type MarkdownBlock,
  type MarkdownInline,
  type MarkdownRange,
  parseMarkdown,
} from '@/registry/lib/markdown-parse'
import { codeLines } from '@/registry/lib/syntax'

/*
 * The changes between a before and an after, by line for code and by word
 * for prose, on one diff of tokens: Myers' O(ND) with the common ends
 * trimmed, and for lines a patience pass first, so code lines up on the
 * lines that appear once on each side rather than on its braces. A change
 * is a run of removed and added tokens between unchanged ones, named by
 * where it starts in before, so its id holds while after still grows.
 *
 * While after is not complete, before past what after has reached stays as
 * it is (`pending`): the last change keeps only as much of before as after
 * has put something in place of, so a rewrite stopped half-way never marks
 * the rest as removed.
 */

/** What a run of tokens did between before and after. */
type DiffOp = 'same' | 'added' | 'removed'

/** Text that one side kept, gained or lost. */
interface DiffSpan {
  op: DiffOp
  text: string
}

/** What a person decided about one change. */
type Resolution = 'accepted' | 'rejected'

/** Decisions by change id. */
type Resolved = Readonly<Record<string, Resolution>>

/** A run of `length` tokens from before's `a` and after's `b`; one side's start is where the run sits in it. */
interface Run {
  op: DiffOp
  a: number
  b: number
  length: number
}

/** Past this many edits, the rest is one change: a removal and an addition. */
const MAX_EDITS = 4000

/** Below this share of a line kept, a pair of lines reads as a whole new line, with no word marks. */
const PAIR_SIMILARITY = 0.5

/** Pairs of lines tried in one change, past which lines pair in order. */
const MAX_PAIRINGS = 2500

function pushRun(runs: Run[], op: DiffOp, a: number, b: number, length: number) {
  if (length <= 0) return
  const last = runs.at(-1)
  const follows =
    last?.op === op &&
    (op === 'added' || last.a + last.length === a) &&
    (op === 'removed' || last.b + last.length === b)
  if (last && follows) last.length += length
  else runs.push({ op, a, b, length })
}

/** Myers' shortest edit script between `a[aLo, aHi)` and `b[bLo, bHi)`, whose ends already differ. */
function myers(
  a: readonly string[],
  b: readonly string[],
  aLo: number,
  aHi: number,
  bLo: number,
  bHi: number,
  runs: Run[],
) {
  const n = aHi - aLo
  const m = bHi - bLo
  const max = Math.min(n + m, MAX_EDITS)
  const offset = max + 1
  const v = new Int32Array(2 * max + 3)
  // Each step's furthest x on diagonals -d..d, kept to walk back along.
  const trace: Int32Array[] = []
  let found = -1
  for (let d = 0; d <= max && found < 0; d++) {
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])
          ? v[offset + k + 1]
          : v[offset + k - 1] + 1
      let y = x - k
      while (x < n && y < m && a[aLo + x] === b[bLo + y]) {
        x++
        y++
      }
      v[offset + k] = x
      if (x >= n && y >= m) found = d
    }
    trace.push(v.slice(offset - d, offset + d + 1))
  }
  if (found < 0) {
    pushRun(runs, 'removed', aLo, bLo, n)
    pushRun(runs, 'added', aHi, bLo, m)
    return
  }

  const steps: Run[] = []
  let x = n
  let y = m
  for (let d = found; d > 0; d--) {
    const k = x - y
    const previous = trace[d - 1]
    const at = (diagonal: number) => previous[diagonal + d - 1]
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1))
    const prevK = down ? k + 1 : k - 1
    const prevX = at(prevK)
    const prevY = prevX - prevK
    const snakeX = down ? prevX : prevX + 1
    const snakeY = down ? prevY + 1 : prevY
    steps.push({
      op: 'same',
      a: aLo + snakeX,
      b: bLo + snakeY,
      length: x - snakeX,
    })
    steps.push(
      down
        ? { op: 'added', a: aLo + prevX, b: bLo + prevY, length: 1 }
        : { op: 'removed', a: aLo + prevX, b: bLo + prevY, length: 1 },
    )
    x = prevX
    y = prevY
  }
  steps.push({ op: 'same', a: aLo, b: bLo, length: x })
  for (const step of steps.reverse()) pushRun(runs, step.op, step.a, step.b, step.length)
}

/** The tokens of `range` that appear exactly once there, by token. */
function uniqueIn(
  tokens: readonly string[],
  lo: number,
  hi: number,
): Map<string, number> {
  const seen = new Map<string, number>()
  const twice = new Set<string>()
  for (let index = lo; index < hi; index++) {
    const token = tokens[index]
    if (seen.has(token)) twice.add(token)
    else seen.set(token, index)
  }
  for (const token of twice) seen.delete(token)
  return seen
}

/** The longest run of anchors in order on both sides: patience sorting on their places in b. */
function longestInOrder(pairs: readonly (readonly [number, number])[]) {
  const tails: number[] = []
  const back = new Int32Array(pairs.length).fill(-1)
  for (let index = 0; index < pairs.length; index++) {
    const value = pairs[index][1]
    let lo = 0
    let hi = tails.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (pairs[tails[mid]][1] < value) lo = mid + 1
      else hi = mid
    }
    if (lo > 0) back[index] = tails[lo - 1]
    tails[lo] = index
  }
  const chain: (readonly [number, number])[] = []
  for (let index = tails.at(-1) ?? -1; index >= 0; index = back[index])
    chain.push(pairs[index])
  return chain.reverse()
}

function diffRange(
  a: readonly string[],
  b: readonly string[],
  aLo: number,
  aHi: number,
  bLo: number,
  bHi: number,
  anchors: boolean,
  runs: Run[],
) {
  let start = 0
  while (aLo + start < aHi && bLo + start < bHi && a[aLo + start] === b[bLo + start])
    start++
  pushRun(runs, 'same', aLo, bLo, start)
  aLo += start
  bLo += start
  let end = 0
  while (aHi - end > aLo && bHi - end > bLo && a[aHi - end - 1] === b[bHi - end - 1])
    end++
  aHi -= end
  bHi -= end

  if (aLo === aHi) pushRun(runs, 'added', aLo, bLo, bHi - bLo)
  else if (bLo === bHi) pushRun(runs, 'removed', aLo, bLo, aHi - aLo)
  else {
    const chain = anchors ? anchorsIn(a, b, aLo, aHi, bLo, bHi) : []
    if (chain.length === 0 && !shareAny(a, b, aLo, aHi, bLo, bHi)) {
      pushRun(runs, 'removed', aLo, bLo, aHi - aLo)
      pushRun(runs, 'added', aHi, bLo, bHi - bLo)
    } else if (chain.length === 0) myers(a, b, aLo, aHi, bLo, bHi, runs)
    else {
      let fromA = aLo
      let fromB = bLo
      for (const [atA, atB] of chain) {
        diffRange(a, b, fromA, atA, fromB, atB, true, runs)
        pushRun(runs, 'same', atA, atB, 1)
        fromA = atA + 1
        fromB = atB + 1
      }
      diffRange(a, b, fromA, aHi, fromB, bHi, true, runs)
    }
  }
  pushRun(runs, 'same', aHi, bHi, end)
}

/** Whether the two ranges have any token in common, so a search for what they keep can find something. */
function shareAny(
  a: readonly string[],
  b: readonly string[],
  aLo: number,
  aHi: number,
  bLo: number,
  bHi: number,
) {
  const inA = new Set(a.slice(aLo, aHi))
  for (let index = bLo; index < bHi; index++) if (inA.has(b[index])) return true
  return false
}

/** Tokens unique on both sides of the range, matched, in the longest order both agree on. */
function anchorsIn(
  a: readonly string[],
  b: readonly string[],
  aLo: number,
  aHi: number,
  bLo: number,
  bHi: number,
) {
  const inB = uniqueIn(b, bLo, bHi)
  const pairs: [number, number][] = []
  for (const [token, atA] of uniqueIn(a, aLo, aHi)) {
    const atB = inB.get(token)
    if (atB !== undefined) pairs.push([atA, atB])
  }
  pairs.sort((one, other) => one[0] - other[0])
  return longestInOrder(pairs)
}

/**
 * The runs that turn tokens `a` into `b`. `anchors` lines them up on tokens
 * found once on each side first (patience), which suits lines of code.
 */
function diffTokens(
  a: readonly string[],
  b: readonly string[],
  { anchors = false }: { anchors?: boolean } = {},
): Run[] {
  const runs: Run[] = []
  diffRange(a, b, 0, a.length, 0, b.length, anchors, runs)
  return runs
}

/** A change's runs as one: the removed and added tokens between two unchanged ones. */
interface Hunk {
  /** Where it starts in before and in after, by token. */
  a: number
  b: number
  removed: number
  added: number
}

/** Runs as unchanged stretches and changes, in order. */
type Piece =
  | { kind: 'same'; a: number; b: number; length: number }
  | ({ kind: 'change'; sentence?: true } & Hunk)

function piecesOf(runs: readonly Run[]): Piece[] {
  const pieces: Piece[] = []
  for (const run of runs) {
    if (run.op === 'same') {
      pieces.push({ kind: 'same', a: run.a, b: run.b, length: run.length })
      continue
    }
    let last = pieces.at(-1)
    if (last?.kind !== 'change') {
      last = { kind: 'change', a: run.a, b: run.b, removed: 0, added: 0 }
      pieces.push(last)
    }
    if (run.op === 'removed') last.removed += run.length
    else last.added += run.length
  }
  return pieces
}

/**
 * While after is still arriving, the last change, when nothing after it is
 * unchanged, keeps only as much of before as after has replaced; the rest of
 * before is pending. A short match where after ends, such as one word or a
 * closing brace, may be the start of a longer rewrite, so it isn't taken as
 * kept until more arrives: `trusted` says which are. Returns how many of
 * before's tokens are pending, from its end.
 */
function holdTail(
  pieces: Piece[],
  complete: boolean,
  trusted: (piece: Piece & { kind: 'same' }) => boolean,
): number {
  if (complete) return 0
  let last = pieces.at(-1)
  const match = pieces.at(-2)
  const earlier = pieces.at(-3)
  if (
    last?.kind === 'change' &&
    last.added === 0 &&
    match?.kind === 'same' &&
    earlier?.kind === 'change' &&
    !trusted(match)
  ) {
    earlier.removed += match.length + last.removed
    earlier.added += match.length
    pieces.length -= 2
    last = earlier
  }
  if (last?.kind !== 'change') return 0
  const kept = Math.min(last.removed, last.added)
  const pending = last.removed - kept
  if (last.added === 0) pieces.pop()
  else last.removed = kept
  return pending
}

/**
 * The changes after may still rewrite while it arrives: from its end back,
 * each change up to the first kept stretch `trusted` takes as kept, since a
 * shorter one can still turn into part of a change, or join two. Empty
 * once after is complete.
 */
function growingOf(
  pieces: readonly Piece[],
  complete: boolean,
  trusted: (piece: Piece & { kind: 'same' }) => boolean,
): Piece[] {
  if (complete) return []
  const growing: Piece[] = []
  for (let index = pieces.length - 1; index >= 0; index--) {
    const piece = pieces[index]
    if (piece.kind === 'same' && trusted(piece)) break
    if (piece.kind === 'change') growing.push(piece)
  }
  return growing
}

/** Whether text holds a letter or a digit, as a word or a line of code does and white space or a brace doesn't. */
const meaningful = (text: string) => /[\p{L}\p{N}]/u.test(text)

/** One line of a code diff: its number on its own side, from 1, and, when paired with its partner, the words it kept and changed. */
interface DiffLine {
  number: number
  text: string
  /** Words this side kept (`same`) and lost or gained; absent when the whole line is the change. */
  words?: DiffSpan[]
}

/** A run of changed lines: before's removed ones, then after's added ones. */
interface CodeChange {
  /** From the line before starts it on, so it holds while after grows. */
  id: string
  /** The line it starts on in before, from 1; for lines only added, the line they go before. */
  beforeLine: number
  /** The line it starts on in after, from 1. */
  afterLine: number
  removed: DiffLine[]
  added: DiffLine[]
}

type CodeDiffRow =
  | { kind: 'same'; before: number; after: number; text: string }
  | { kind: 'change'; change: CodeChange }
  /** A line of before that after hasn't reached yet. */
  | { kind: 'pending'; before: number; text: string }

interface CodeDiff {
  rows: CodeDiffRow[]
  changes: CodeChange[]
  /** The changes after may still rewrite while it arrives, which can't be decided yet. */
  growing: string[]
  /** How before ends its lines, `\r\n` or `\n`, and whether each side ends with one, for `resolveCode`. */
  eol: string
  ends: { before: boolean; after: boolean }
}

let wordSegmenter: Intl.Segmenter | null = null

// Engines disagree on a full stop or a colon between letters: Node keeps `plan.price` one word and Chrome splits it, so a page drawn on a server changed on hydration. It is always split.
const BETWEEN_LETTERS = /(?<=[\p{L}\p{M}])([.:])(?=\p{L})/u

/**
 * `text` as tokens: each word, each run of white space and each other mark
 * on its own, from `Intl.Segmenter`, so Chinese and Japanese split by word.
 */
function wordsOf(text: string): string[] {
  wordSegmenter ??= new Intl.Segmenter(undefined, { granularity: 'word' })
  const tokens: string[] = []
  for (const { segment } of wordSegmenter.segment(text)) {
    for (const piece of segment.split(BETWEEN_LETTERS)) if (piece) tokens.push(piece)
  }
  return tokens
}

/** The words of a pair of lines, each side's own, and how much of them both kept, from 0 to 1. */
function pairWords(before: string, after: string) {
  const a = wordsOf(before)
  const b = wordsOf(after)
  const removed: DiffSpan[] = []
  const added: DiffSpan[] = []
  let kept = 0
  const push = (spans: DiffSpan[], op: DiffOp, text: string) => {
    const last = spans.at(-1)
    if (last?.op === op) last.text += text
    else spans.push({ op, text })
  }
  for (const run of diffTokens(a, b)) {
    if (run.op === 'same') {
      const text = a.slice(run.a, run.a + run.length).join('')
      // White space alone doesn't make two lines alike.
      kept += text.trim().length
      push(removed, 'same', text)
      push(added, 'same', text)
    } else if (run.op === 'removed') {
      push(removed, 'removed', a.slice(run.a, run.a + run.length).join(''))
    } else push(added, 'added', b.slice(run.b, run.b + run.length).join(''))
  }
  const size = Math.max(before.trim().length, after.trim().length)
  return { removed, added, similarity: size === 0 ? 1 : kept / size }
}

/**
 * A change's lines, with each removed line paired, in order, to the first
 * added line still free that keeps most of it, and the words of each pair
 * marked. A change too large to try every pair pairs its lines by place.
 */
function pairLines(removed: DiffLine[], added: DiffLine[]) {
  const mark = (line: DiffLine, partner: DiffLine) => {
    const pair = pairWords(line.text, partner.text)
    if (pair.similarity < PAIR_SIMILARITY) return false
    line.words = pair.removed
    partner.words = pair.added
    return true
  }
  if (removed.length * added.length > MAX_PAIRINGS) {
    for (let index = 0; index < Math.min(removed.length, added.length); index++) {
      mark(removed[index], added[index])
    }
    return
  }
  let from = 0
  for (const line of removed) {
    for (let index = from; index < added.length; index++) {
      if (!mark(line, added[index])) continue
      from = index + 1
      break
    }
    if (from >= added.length) return
  }
}

type Kept = Piece & { kind: 'same' }

/** A line's indent in columns, a tab taken as 8 as git does; the next line with text gives a blank one's. */
function indentAt(lines: readonly string[], at: number): number {
  for (let index = at; index < lines.length; index++) {
    if (lines[index].trim() === '') continue
    let columns = 0
    for (const char of lines[index]) {
      if (char === '\t') columns += 8 - (columns % 8)
      else if (char.trim() === '') columns++
      else break
    }
    return columns
  }
  return 0
}

/**
 * A block added between two alike, such as a button among buttons, can be
 * marked from more than one line, since the lines at its edges repeat. Each
 * change that only adds or only removes moves to the edges with the least
 * indent, then the most blank lines beside them, then the furthest down, as
 * git places them, so a block is marked from its own first line to its last.
 */
function slideEdges(
  pieces: Piece[],
  a: readonly string[],
  b: readonly string[],
  growing: ReadonlySet<Piece>,
): Piece[] {
  for (let index = 0; index < pieces.length; index++) {
    const piece = pieces[index]
    if (piece.kind !== 'change' || growing.has(piece)) continue
    if (piece.removed > 0 === piece.added > 0) continue
    const [lines, from, length] =
      piece.added > 0 ? [b, piece.b, piece.added] : [a, piece.a, piece.removed]
    // Changes sit between kept stretches, and one between two changes keeps a line, or they would be one.
    const before = pieces[index - 1] as Kept | undefined
    const after = pieces[index + 1] as Kept | undefined
    const upMost = (before?.length ?? 0) - (index > 1 ? 1 : 0)
    const downMost = (after?.length ?? 0) - (index < pieces.length - 2 ? 1 : 0)
    let up = 0
    while (up < upMost && lines[from - up - 1] === lines[from + length - up - 1]) up++
    let down = 0
    while (down < downMost && lines[from + down] === lines[from + length + down]) down++
    const isBlank = (at: number) => lines[at]?.trim() === ''
    const score = (by: number) => {
      const edges = [from + by, from + length + by]
      const indent = edges.reduce((sum, edge) => sum + indentAt(lines, edge), 0)
      const blanks = edges.filter((edge) => isBlank(edge - 1) || isBlank(edge)).length
      return { indent, blanks }
    }
    let by = down
    let best = score(down)
    for (let to = down - 1; to >= -up; to--) {
      const next = score(to)
      if (
        next.indent < best.indent ||
        (next.indent === best.indent && next.blanks > best.blanks)
      ) {
        by = to
        best = next
      }
    }
    if (by === 0) continue
    if (before) before.length += by
    else pieces.splice(index++, 0, { kind: 'same', a: 0, b: 0, length: by })
    piece.a += by
    piece.b += by
    if (after) {
      after.a += by
      after.b += by
      after.length -= by
    } else {
      const [endA, endB] = [piece.a + piece.removed, piece.b + piece.added]
      pieces.push({ kind: 'same', a: endA, b: endB, length: -by })
    }
  }
  return pieces.filter((piece) => piece.kind === 'change' || piece.length > 0)
}

/** The changes between two texts by line, each pair of changed lines marked by word. */
function diffCode(
  before: string,
  after: string,
  { complete = true }: { complete?: boolean } = {},
): CodeDiff {
  const a = before === '' ? [] : codeLines(before)
  const b = after === '' ? [] : codeLines(after)
  const found = piecesOf(diffTokens(a, b, { anchors: true }))
  // A kept line with a word in it is taken as kept; a brace or a blank line may be the start of a rewrite.
  const trusted = (piece: Piece & { kind: 'same' }) =>
    a.slice(piece.a, piece.a + piece.length).some(meaningful)
  const pending = holdTail(found, complete, trusted)
  const growing = new Set<Piece>(growingOf(found, complete, trusted))
  // Named before its edges move, so a decision holds while more of after arrives.
  const ids = new Map(found.map((piece) => [piece, `line-${piece.a + 1}`]))
  const pieces = slideEdges(found, a, b, growing)
  const rows: CodeDiffRow[] = []
  const changes: CodeChange[] = []
  const growingIds: string[] = []
  for (const piece of pieces) {
    if (piece.kind === 'same') {
      for (let index = 0; index < piece.length; index++) {
        rows.push({
          kind: 'same',
          before: piece.a + index + 1,
          after: piece.b + index + 1,
          text: a[piece.a + index],
        })
      }
      continue
    }
    const change: CodeChange = {
      id: ids.get(piece)!,
      beforeLine: piece.a + 1,
      afterLine: piece.b + 1,
      removed: a
        .slice(piece.a, piece.a + piece.removed)
        .map((text, index) => ({ number: piece.a + index + 1, text })),
      added: b
        .slice(piece.b, piece.b + piece.added)
        .map((text, index) => ({ number: piece.b + index + 1, text })),
    }
    pairLines(change.removed, change.added)
    if (growing.has(piece)) growingIds.push(change.id)
    changes.push(change)
    rows.push({ kind: 'change', change })
  }
  for (let index = a.length - pending; index < a.length; index++) {
    rows.push({ kind: 'pending', before: index + 1, text: a[index] })
  }
  const eol = /\r\n/.test(before || after) ? '\r\n' : '\n'
  const ends = { before: /\n$/.test(before), after: /\n$/.test(after) }
  return { rows, changes, growing: growingIds, eol, ends }
}

/** A run of changed words in prose: what before had there, and what after puts in its place. */
interface TextChange {
  /** From the character before starts it at, so it holds while after grows. */
  id: string
  removed: string
  added: string
  /** `'sentence'` when more than half of one sentence's words change: the whole sentence is the change. */
  shape: 'words' | 'sentence'
}

type TextDiffPart =
  | { kind: 'same'; text: string }
  | { kind: 'change'; change: TextChange }
  /** Before that after hasn't reached yet. */
  | { kind: 'pending'; text: string }

interface TextDiff {
  parts: TextDiffPart[]
  changes: TextChange[]
  /** Every change while after arrives, since a sentence's grouping is known only once it ends; none once complete. */
  growing: string[]
}

let sentenceSegmenter: Intl.Segmenter | null = null

/** Each sentence of `text` as the range of its tokens, from `Intl.Segmenter`, by where each token starts. */
function sentencesOf(text: string, starts: readonly number[]) {
  sentenceSegmenter ??= new Intl.Segmenter(undefined, {
    granularity: 'sentence',
  })
  const ranges: { lo: number; hi: number }[] = []
  let token = 0
  for (const { index, segment } of sentenceSegmenter.segment(text)) {
    const end = index + segment.length
    const lo = token
    while (token < starts.length - 1 && starts[token] < end) token++
    ranges.push({ lo, hi: token })
  }
  return ranges
}

/** Where before's token `at` falls in after, past (`'last'`) or short of (`'first'`) any words only added there. */
function placeIn(pieces: readonly Piece[], at: number, end: 'first' | 'last') {
  const places: number[] = []
  for (const piece of pieces) {
    if (piece.kind === 'same') {
      if (at >= piece.a && at <= piece.a + piece.length)
        places.push(piece.b + at - piece.a)
    } else {
      if (at === piece.a) places.push(piece.b)
      if (at === piece.a + piece.removed) places.push(piece.b + piece.added)
    }
  }
  return end === 'first' ? Math.min(...places) : Math.max(...places)
}

/**
 * Pieces with before's tokens `[lo, hi)` as one change, and every change
 * that reaches into them taken in whole: the stretches kept on either side
 * are cut where it starts and ends.
 */
function joinRange(pieces: readonly Piece[], lo: number, hi: number): Piece[] {
  for (let grew = true; grew;) {
    grew = false
    for (const piece of pieces) {
      if (piece.kind !== 'change' || piece.removed === 0) continue
      if (piece.a < hi && piece.a + piece.removed > lo) {
        const from = Math.min(lo, piece.a)
        const to = Math.max(hi, piece.a + piece.removed)
        grew ||= from !== lo || to !== hi
        lo = from
        hi = to
      }
    }
  }
  const bLo = placeIn(pieces, lo, 'first')
  const bHi = placeIn(pieces, hi, 'last')
  const head: Piece[] = []
  const tail: Piece[] = []
  for (const piece of pieces) {
    if (piece.kind === 'same') {
      const end = piece.a + piece.length
      if (piece.a < lo) head.push({ ...piece, length: Math.min(end, lo) - piece.a })
      const from = Math.max(piece.a, hi)
      if (from < end)
        tail.push({
          ...piece,
          a: from,
          b: piece.b + from - piece.a,
          length: end - from,
        })
    } else if (piece.a + piece.removed <= lo && piece.b + piece.added <= bLo)
      head.push(piece)
    else if (piece.a >= hi && piece.b >= bHi) tail.push(piece)
  }
  const joined: Piece = {
    kind: 'change',
    a: lo,
    b: bLo,
    removed: hi - lo,
    added: bHi - bLo,
    sentence: true,
  }
  return [...head, joined, ...tail]
}

/**
 * Each sentence of before that the changes rewrote, more than half of its
 * words removed, as one change from its first word to its last: a sentence
 * mostly rewritten reads as one change, not a wall of marks.
 */
function joinSentences(
  pieces: Piece[],
  before: string,
  a: readonly string[],
  starts: readonly number[],
): Piece[] {
  const removed = new Set<number>()
  for (const piece of pieces) {
    if (piece.kind !== 'change') continue
    for (let index = piece.a; index < piece.a + piece.removed; index++) removed.add(index)
  }
  let joined = pieces
  for (const { lo, hi } of sentencesOf(before, starts)) {
    const words: number[] = []
    for (let index = lo; index < hi; index++) if (meaningful(a[index])) words.push(index)
    const gone = words.filter((index) => removed.has(index)).length
    if (words.length === 0 || gone * 2 <= words.length) continue
    joined = joinRange(joined, words[0], words.at(-1)! + 1)
  }
  return joined
}

/**
 * The changes between two texts by word. Two changes with only white space
 * between them are one, so "the quick" to "a slow" is one change, not two,
 * and once after is complete a sentence more than half rewritten is one
 * change. While after arrives nothing is grouped by sentence, since where a
 * sentence ends is only known once it does.
 */
function diffText(
  before: string,
  after: string,
  {
    complete = true,
    sentences = true,
  }: {
    complete?: boolean
    /** Whether a sentence more than half rewritten is one change, as a person deciding it wants; a view only to read marks just the words. */
    sentences?: boolean
  } = {},
): TextDiff {
  const a = wordsOf(before)
  const b = wordsOf(after)
  const pieces = piecesOf(diffTokens(a, b))
  // White space kept between two changes joins them, and so does one word
  // next to a change that only adds or only removes: "getting in touch" to
  // "writing in" reads as one rewritten phrase, not a word at a time.
  const onlyOneSide = (piece: Piece & { kind: 'change' }) =>
    piece.removed === 0 || piece.added === 0
  for (let index = pieces.length - 2; index > 0; index--) {
    const piece = pieces[index]
    const previous = pieces[index - 1]
    const next = pieces[index + 1]
    if (piece.kind !== 'same' || previous?.kind !== 'change' || next?.kind !== 'change')
      continue
    const words = a.slice(piece.a, piece.a + piece.length).filter(meaningful).length
    if (words > 1 || (words === 1 && !onlyOneSide(previous) && !onlyOneSide(next)))
      continue
    previous.removed += piece.length + next.removed
    previous.added += piece.length + next.added
    pieces.splice(index, 2)
  }
  // Two words or more where after ends are taken as kept.
  const trusted = (piece: Piece & { kind: 'same' }) =>
    a.slice(piece.a, piece.a + piece.length).filter(meaningful).length >= 2
  const pending = holdTail(pieces, complete, trusted)
  // Where each token starts in before, for the changes' ids and its sentences.
  const starts: number[] = []
  let offset = 0
  for (const token of a) {
    starts.push(offset)
    offset += token.length
  }
  starts.push(offset)

  const parts: TextDiffPart[] = []
  const changes: TextChange[] = []
  for (const piece of complete && sentences
    ? joinSentences(pieces, before, a, starts)
    : pieces) {
    if (piece.kind === 'same') {
      parts.push({
        kind: 'same',
        text: a.slice(piece.a, piece.a + piece.length).join(''),
      })
      continue
    }
    const change: TextChange = {
      id: `at-${starts[piece.a]}`,
      removed: a.slice(piece.a, piece.a + piece.removed).join(''),
      added: b.slice(piece.b, piece.b + piece.added).join(''),
      shape: piece.sentence ? 'sentence' : 'words',
    }
    changes.push(change)
    parts.push({ kind: 'change', change })
  }
  if (pending > 0)
    parts.push({ kind: 'pending', text: a.slice(a.length - pending).join('') })
  return {
    parts,
    changes,
    growing: complete ? [] : changes.map((change) => change.id),
  }
}

/** Words taken out of a Markdown text: what a reader saw of them, and where they go in after. */
interface MarkdownRemoval {
  /** Where they go in after's source. */
  at: number
  /** What a reader saw of them, with the Markdown syntax taken out. */
  words: string
  /** Before's lines, with the breaks that set them apart, when the removal is whole blocks such as a paragraph or list items: put in at `at` and drawn as blocks of their own. */
  lines?: string
}

/** A fenced code block a change reached, drawn as a Code diff where it sits in after. */
interface MarkdownCodeChange extends MarkdownRange {
  language: string | null
  /** Its code in before: empty for a block after added. */
  before: string
  /** Its code in after: empty for a block before had, whose range in after is empty, where it was. */
  after: string
}

/** What changed between two Markdown texts, as a reader sees them. */
interface MarkdownChanges {
  /** Ranges of after's source, outside fenced code, whose words are new. */
  added: MarkdownRange[]
  removed: MarkdownRemoval[]
  code: MarkdownCodeChange[]
}

/** A stretch of the text a reader sees: `verbatim` when it is the source itself, so a part of it can be cut. */
interface Seen extends MarkdownRange {
  value: string
  verbatim: boolean
}

/** Every stretch of a Markdown source a reader sees outside fenced code, in order: its text and alt text, never its syntax. */
function seenOf(blocks: readonly MarkdownBlock[], source: string): Seen[] {
  const out: Seen[] = []
  const leaf = (from: number, to: number, value: string) =>
    out.push({ from, to, value, verbatim: source.slice(from, to) === value })
  const walk = (list: readonly MarkdownInline[]) => {
    for (const inline of list) {
      if ('children' in inline) walk(inline.children)
      else if (inline.type === 'text' || inline.type === 'code')
        leaf(inline.from, inline.to, inline.value)
      else if (inline.type === 'image') leaf(inline.from, inline.to, inline.alt)
    }
  }
  const visit = (block: MarkdownBlock) => {
    switch (block.type) {
      case 'paragraph':
      case 'heading':
        return walk(block.children)
      case 'quote':
        return block.children.forEach(visit)
      case 'list':
        return block.items.forEach((item) => item.children.forEach(visit))
      case 'table':
        block.head.forEach(walk)
        return block.rows.forEach((row) => row.forEach(walk))
      case 'html':
        return leaf(block.from, block.to, block.value)
    }
  }
  blocks.forEach(visit)
  return out
}

/** What a reader sees of `[from, to)` of a source: its words, one space between them. */
function seenText(seen: readonly Seen[], from: number, to: number): string {
  let text = ''
  let last: Seen | null = null
  for (const stretch of seen) {
    if (stretch.to <= from || stretch.from >= to) continue
    const piece = stretch.verbatim
      ? stretch.value.slice(
          Math.max(from, stretch.from) - stretch.from,
          Math.min(to, stretch.to) - stretch.from,
        )
      : stretch.value
    text += last !== null && last.to < stretch.from ? ` ${piece}` : piece
    last = stretch
  }
  return text.replace(/\s+/g, ' ').trim()
}

const lineStart = (text: string, at: number) => text.lastIndexOf('\n', at - 1) + 1
const lineEnd = (text: string, at: number) => {
  const end = text.indexOf('\n', at)
  return end === -1 ? text.length : end
}

/** The line breaks that run on from `at`. */
const breaksAt = (text: string, at: number) => /^\n*/.exec(text.slice(at))![0]

/** What starts a line before its words: list markers, a quote's `>`, a heading's `#`s. */
const LINE_MARKERS = /^(?:[ \t]*(?:[-+*]|\d{1,9}[.)]|>|#{1,6})(?:[ \t]+|$))*[ \t]*$/

/** `[from, to)` of `text` without the white space at its ends. */
function trimmed(text: string, from: number, to: number): MarkdownRange {
  while (from < to && /\s/.test(text[from])) from++
  while (to > from && /\s/.test(text[to - 1])) to--
  return { from, to }
}

/** Whether `[from, to)` of `text`, without white space at its ends, is whole lines, their markers aside. */
function isWholeLines(text: string, from: number, to: number) {
  const range = trimmed(text, from, to)
  return (
    range.from < range.to &&
    LINE_MARKERS.test(text.slice(lineStart(text, range.from), range.from)) &&
    range.to === lineEnd(text, range.to)
  )
}

/** The markers a line starts with, its numbers as one, so "2." and "3." match. */
function lineMarkers(text: string, at: number) {
  const line = text.slice(lineStart(text, at), lineEnd(text, at))
  return /^[ \t]*(?:(?:[-+*]|\d{1,9}[.)]|>|#{1,6})[ \t]+)*/
    .exec(line)![0]
    .replace(/\d+/g, '1')
    .trim()
}

/**
 * Whether before's line `range` was rewritten inside one line of after of
 * the same kind, such as a heading's words or a list item's: its words are
 * then struck inside that block, not as a block of their own.
 */
function inOneLine(
  before: string,
  range: MarkdownRange,
  after: string,
  b: number,
  bEnd: number,
) {
  const words = trimmed(after, b, bEnd)
  return (
    words.from < words.to &&
    !before.slice(range.from, range.to).includes('\n') &&
    lineEnd(after, words.from) >= words.to &&
    lineMarkers(before, range.from) === lineMarkers(after, words.from)
  )
}

/** A top-level fenced code block. */
interface Fence extends MarkdownRange {
  language: string | null
  value: string
}

function fencesOf(blocks: readonly MarkdownBlock[], source: string): Fence[] {
  return blocks.flatMap((block) =>
    block.type === 'code' && codeValueFrom(source, block) !== null
      ? [{ from: block.from, to: block.to, language: block.language, value: block.value }]
      : [],
  )
}

/** `[from, to)` less the ranges `out`, as the pieces left. */
function less(from: number, to: number, out: readonly MarkdownRange[]): MarkdownRange[] {
  const pieces: MarkdownRange[] = []
  let at = from
  for (const range of out) {
    if (range.to <= at || range.from >= to) continue
    if (range.from > at) pieces.push({ from: at, to: range.from })
    at = Math.max(at, range.to)
  }
  if (at < to) pieces.push({ from: at, to })
  return pieces
}

/**
 * Where removed blocks go back in after, near `b`: the start of the line
 * that holds `b` when only markers come before it there, or else of the
 * next line, past any blank lines.
 */
function blockPlace(after: string, b: number) {
  const start = lineStart(after, b)
  let at = LINE_MARKERS.test(after.slice(start, b)) ? start : lineEnd(after, b) + 1
  at = Math.min(at, after.length)
  return Math.min(at + breaksAt(after, at).length, after.length)
}

/**
 * Before's whole lines `[from, to)`, with their markers, as the text to put
 * back at `at` in after: a paragraph set apart by blank lines, so it never
 * runs on into the line beside it, and a list item, a quote or a heading by
 * the breaks it had in before.
 */
function wholeLines(
  before: string,
  after: string,
  { from, to }: MarkdownRange,
  at: number,
  words: string,
): MarkdownRemoval {
  const text = before.slice(lineStart(before, from), to)
  const paragraph = !/^[ \t]*(?:[-+*]|\d{1,9}[.)]|>|#|\|)/.test(text)
  if (at >= after.length) {
    const has = /\n*$/.exec(after)![0].length
    const want = /\n*$/.exec(before.slice(0, lineStart(before, from)))![0].length || 2
    return { at, words, lines: '\n'.repeat(Math.max(0, want - has)) + text }
  }
  const ends = /\n*$/.exec(after.slice(0, at))![0].length
  const head = at === 0 ? '' : '\n'.repeat(Math.max(0, (paragraph ? 2 : 1) - ends))
  const tail = paragraph ? '\n\n' : breaksAt(before, to) || '\n'
  return { at, words, lines: head + text + tail }
}

/**
 * The changes between two Markdown texts as a reader sees them, on the
 * Text diff's word diff of their sources. A change to syntax alone, such as
 * a word made bold or a link's address, isn't one. Whole blocks taken out,
 * such as a paragraph, or several lines rewritten as others, come back as
 * `lines`, drawn as blocks of their own where they were; a change inside one
 * line is marked inside its block. A fenced code block a change reached is
 * a `code` change, drawn as a Code diff, since a word struck in code reads
 * as code; one in a list or a quote isn't marked.
 */
function markdownChanges(
  before: string,
  after: string,
  { complete = true }: { complete?: boolean } = {},
): MarkdownChanges {
  const blocksBefore = parseMarkdown(before).blocks
  const blocksAfter = parseMarkdown(after).blocks
  const seenBefore = seenOf(blocksBefore, before)
  const seenAfter = seenOf(blocksAfter, after)
  const fencesBefore = fencesOf(blocksBefore, before)
  const fencesAfter = fencesOf(blocksAfter, after)
  const added: MarkdownRange[] = []
  const removed: MarkdownRemoval[] = []
  // Each run of the diff, to find where a place in before is in after.
  const runs: { a: number; aEnd: number; b: number; same: boolean }[] = []
  const { parts } = diffText(before, after, { complete, sentences: false })
  let a = 0
  let b = 0
  parts.forEach((part, index) => {
    if (part.kind === 'pending') return
    if (part.kind === 'same') {
      runs.push({ a, aEnd: a + part.text.length, b, same: true })
      a += part.text.length
      b += part.text.length
      return
    }
    const { change } = part
    const aEnd = a + change.removed.length
    const bEnd = b + change.added.length
    runs.push({ a, aEnd, b, same: false })
    for (const piece of less(b, bEnd, fencesAfter)) {
      const words = seenText(seenAfter, piece.from, piece.to)
      if (meaningful(words) && words !== seenText(seenBefore, a, aEnd))
        added.push(trimmed(after, piece.from, piece.to))
    }
    const pieces = less(a, aEnd, fencesBefore)
    for (const piece of pieces) {
      const words = seenText(seenBefore, piece.from, piece.to)
      // The same words, only marked up anew, such as a word made bold, are no change.
      if (!meaningful(words) || words === seenText(seenAfter, b, bEnd)) continue
      let { from, to } = piece
      // A removal alone may slide over the same text on either side to whole lines, since a diff may cut "B.\n\nPara " out of "Para A.\n\nPara B.\n\nPara".
      let place = b
      if (change.added === '' && pieces.length === 1 && !isWholeLines(before, from, to)) {
        const back = sameLength(parts[index - 1])
        const on = sameLength(parts[index + 1])
        let shift = 0
        while (shift < back && before[from - shift - 1] === before[to - shift - 1])
          shift++
        for (let by = -shift; by <= on; by++) {
          if (by > -shift && before[from + by - 1] !== before[to + by - 1]) break
          if (isWholeLines(before, from + by, to + by)) {
            from += by
            to += by
            place += by
            break
          }
        }
      }
      const range = trimmed(before, from, to)
      const seen = seenText(seenBefore, range.from, range.to)
      if (isWholeLines(before, from, to) && !inOneLine(before, range, after, b, bEnd))
        removed.push(wholeLines(before, after, range, blockPlace(after, place), seen))
      else removed.push({ at: place, words: seen })
    }
    a = aEnd
    b = bEnd
  })
  const toAfter = (at: number) => {
    const run = runs.find((one) => at >= one.a && at < one.aEnd) ?? runs.at(-1)
    if (!run) return 0
    return run.same ? run.b + Math.min(at, run.aEnd) - run.a : run.b
  }
  const code: MarkdownCodeChange[] = []
  const paired = new Set<Fence>()
  for (const fence of fencesBefore) {
    const from = toAfter(fence.from)
    const to = toAfter(fence.to - 1) + 1
    const match = fencesAfter.find(
      (other) => !paired.has(other) && other.from < to && other.to > from,
    )
    if (match) {
      paired.add(match)
      if (match.value !== fence.value)
        code.push({
          from: match.from,
          to: match.to,
          language: match.language,
          before: fence.value,
          after: match.value,
        })
    } else {
      const at = blockPlace(after, from)
      code.push({
        from: at,
        to: at,
        language: fence.language,
        before: fence.value,
        after: '',
      })
    }
  }
  for (const fence of fencesAfter)
    if (!paired.has(fence))
      code.push({
        from: fence.from,
        to: fence.to,
        language: fence.language,
        before: '',
        after: fence.value,
      })
  code.sort((x, y) => x.from - y.from)
  return { added, removed, code }
}

const sameLength = (part: TextDiffPart | undefined) =>
  part?.kind === 'same' ? part.text.length : 0

/** A stretch of a Markdown text's changes to draw: Markdown with its changes, or a fenced code block's Code diff. */
type MarkdownDrawnPart =
  | {
      kind: 'markdown'
      source: string
      /** Ranges of `source` whose words are new. */
      added: MarkdownRange[]
      /** Ranges of `source` that hold removed blocks. */
      removedLines: MarkdownRange[]
      /** Removed words, each where it goes in `source`. */
      removedWords: { at: number; words: string }[]
    }
  | { kind: 'code'; language: string | null; before: string; after: string }

/**
 * After's source with each removal of whole blocks put back where it was,
 * cut where each changed code block sits, and every change moved to where
 * it then sits. What was removed shows before what was added in its place.
 */
function drawMarkdownChanges(
  after: string,
  { added, removed, code }: MarkdownChanges,
): MarkdownDrawnPart[] {
  const inserts = removed
    .filter((removal) => removal.lines !== undefined)
    .map((removal) => ({ at: removal.at, lines: removal.lines! }))
    .sort((x, y) => x.at - y.at)
  // Where `at` of after lands once the lines are in: past those put in at it when `past`.
  const moved = (at: number, past: boolean) => {
    let shift = 0
    for (const insert of inserts)
      if (insert.at < at || (past && insert.at === at)) shift += insert.lines.length
    return at + shift
  }
  let source = ''
  let from = 0
  const removedLines: MarkdownRange[] = []
  for (const insert of inserts) {
    source += after.slice(from, insert.at)
    removedLines.push(trimmed(insert.lines, 0, insert.lines.length))
    removedLines[removedLines.length - 1] = {
      from: source.length + removedLines.at(-1)!.from,
      to: source.length + removedLines.at(-1)!.to,
    }
    source += insert.lines
    from = insert.at
  }
  source += after.slice(from)
  const addedAt = added.map((range) => ({
    from: moved(range.from, true),
    to: moved(range.to, false),
  }))
  const wordsAt = removed
    .filter((removal) => removal.lines === undefined)
    .map(({ at, words }) => ({ at: moved(at, true), words }))
  const parts: MarkdownDrawnPart[] = []
  const prose = (start: number, end: number, last: boolean) => {
    const inside = (range: MarkdownRange) => range.from < end && range.to > start
    const clip = (range: MarkdownRange) => ({
      from: Math.max(range.from, start) - start,
      to: Math.min(range.to, end) - start,
    })
    const text = source.slice(start, end)
    const words = wordsAt.filter(({ at }) => at >= start && (last ? at <= end : at < end))
    if (!text.trim() && !words.length) return
    parts.push({
      kind: 'markdown',
      source: text,
      added: addedAt.filter(inside).map(clip),
      removedLines: removedLines.filter(inside).map(clip),
      removedWords: words.map(({ at, words }) => ({ at: at - start, words })),
    })
  }
  let at = 0
  for (const change of code) {
    const start = moved(change.from, true)
    const end = change.to === change.from ? start : moved(change.to, false)
    prose(at, start, false)
    parts.push({
      kind: 'code',
      language: change.language,
      before: change.before,
      after: change.after,
    })
    at = end
  }
  prose(at, source.length, true)
  return parts
}

/** What a change leaves: after's text once accepted, before's once rejected, and `rest`'s for one not decided. */
function keeps(id: string, resolved: Resolved, rest: Resolution) {
  return (resolved[id] ?? rest) === 'accepted'
}

/**
 * The code once each change is decided: its added lines where accepted, its
 * removed ones where rejected, and undecided ones as `rest` says. Lines after
 * hasn't reached stay as before has them. Lines end as before's do, and the
 * last one with a line ending where the side its line came from has one.
 */
function resolveCode(diff: CodeDiff, resolved: Resolved, rest: Resolution): string {
  const lines: string[] = []
  for (const row of diff.rows) {
    if (row.kind !== 'change') lines.push(row.text)
    else {
      const side = keeps(row.change.id, resolved, rest)
        ? row.change.added
        : row.change.removed
      for (const line of side) lines.push(line.text)
    }
  }
  const last = diff.rows.at(-1)
  // A final line ending is no change of its own, so with no change at the end, before's stays.
  const fromAfter = last?.kind === 'change' && keeps(last.change.id, resolved, rest)
  const ends = fromAfter ? diff.ends.after : diff.ends.before
  return lines.join(diff.eol) + (ends && lines.length > 0 ? diff.eol : '')
}

/** The prose once each change is decided, as `resolveCode` does for code. */
function resolveText(diff: TextDiff, resolved: Resolved, rest: Resolution): string {
  return diff.parts
    .map((part) =>
      part.kind !== 'change'
        ? part.text
        : keeps(part.change.id, resolved, rest)
          ? part.change.added
          : part.change.removed,
    )
    .join('')
}

/** A run of pieces that read in one direction: `start` to `end`, not including `end`. */
interface DirectionRun {
  /** Undefined when nothing in it has a letter that sets a direction, such as a row of numbers. */
  dir: 'ltr' | 'rtl' | undefined
  start: number
  end: number
}

// Letters of the scripts written right to left.
const rightToLeft =
  /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}\p{Script=Hanifi_Rohingya}]/u

/** The direction of a piece's first letter, or undefined when it has none. */
function directionOf(piece: string): 'ltr' | 'rtl' | undefined {
  const letter = /\p{L}/u.exec(piece)
  return letter === null ? undefined : rightToLeft.test(letter[0]) ? 'rtl' : 'ltr'
}

/**
 * Prose's pieces (words, marks, white space, and '' for something set among
 * them with no text) grouped into runs of one direction, in order, so each
 * run can sit in an isolate of its own and its words read as plain text
 * would. A piece takes the direction of its first letter; one with none, such
 * as a number, joins the run it sits in, or the next one at the start. White
 * space and '' at a run's edges belong to no run: between two runs, plain
 * text gives it the passage's direction, and inside a run it would sit at
 * the wrong end of one written the other way.
 */
function directionRuns(pieces: readonly string[]): DirectionRun[] {
  const directions = pieces.map(directionOf)
  const filling = (piece: string) => piece.trim() === ''
  // What fills the gap between two pieces of one run is the run's, as `end` reaches past it.
  const runs: DirectionRun[] = []
  let current: 'ltr' | 'rtl' | undefined = directions.find((dir) => dir !== undefined)
  for (const [index, piece] of pieces.entries()) {
    current = directions[index] ?? current
    if (filling(piece)) continue
    const last = runs.at(-1)
    if (last && last.dir === current) last.end = index + 1
    else runs.push({ dir: current, start: index, end: index + 1 })
  }
  return runs
}

export {
  diffCode,
  diffText,
  diffTokens,
  directionRuns,
  drawMarkdownChanges,
  markdownChanges,
  resolveCode,
  resolveText,
  wordsOf,
}
export type {
  CodeChange,
  CodeDiff,
  CodeDiffRow,
  DiffLine,
  DiffOp,
  DiffSpan,
  DirectionRun,
  MarkdownChanges,
  MarkdownCodeChange,
  MarkdownDrawnPart,
  MarkdownRemoval,
  Resolution,
  Resolved,
  Run,
  TextChange,
  TextDiff,
  TextDiffPart,
}
