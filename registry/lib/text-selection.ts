/*
 * What a person selects on the page, as a range of the text the page draws:
 * the Markdown finds it in its source, the Diff in the passage it shows.
 */

/** A range of a text, in characters. */
interface TextRange {
  start: number
  end: number
}

/** An element that draws characters `at` to `end` of a text. */
interface TextPiece {
  element: Element
  at: number
  end: number
  /** What it draws isn't its characters one for one, such as a picture: an edge inside takes all of it. */
  whole?: boolean
}

const textLength = (element: Element) => element.textContent?.length ?? 0

/** How far into `piece` a range's edge lies, in characters of the text: null when it isn't inside. */
function placeIn(
  { element, at, end, whole }: TextPiece,
  node: Node,
  offset: number,
  edge: 'start' | 'end',
): number | null {
  if (!element.contains(node)) return null
  const before = element.ownerDocument.createRange()
  before.setStart(element, 0)
  before.setEnd(node, offset)
  const length = before.toString().length
  if (!whole) return Math.min(at + length, end)
  if (length === 0 && offset === 0) return at
  if (length === textLength(element)) return end
  return edge === 'start' ? at : end
}

/**
 * Where `range`, a range of the page, falls in `text`, which `pieces` draw in
 * order, without the white space at its ends: null when it holds none of it.
 * An edge between two pieces, or at the near end of one, goes to the piece the
 * range reaches first from there.
 */
function textRangeOf(
  range: Range,
  pieces: readonly TextPiece[],
  text: string,
): TextRange | null {
  const edgeOf = (edge: 'start' | 'end'): number | null => {
    const isStart = edge === 'start'
    const node = isStart ? range.startContainer : range.endContainer
    const offset = isStart ? range.startOffset : range.endOffset
    const point = node.ownerDocument!.createRange()
    point.setStart(node, offset)
    for (const piece of isStart ? pieces : [...pieces].reverse()) {
      const place = placeIn(piece, node, offset, edge)
      if (place !== null) {
        if (place !== (isStart ? piece.end : piece.at)) return place
      } else if (
        isStart ? point.comparePoint(piece.element, 0) >= 0 : isPast(piece, point)
      )
        return isStart ? piece.at : piece.end
    }
    return null
  }
  let start = edgeOf('start')
  let end = edgeOf('end')
  if (start === null || end === null) return null
  while (start < end && /\s/u.test(text.charAt(start))) start++
  while (end > start && /\s/u.test(text.charAt(end - 1))) end--
  return end > start ? { start, end } : null
}

const isPast = ({ element }: TextPiece, point: Range) =>
  point.comparePoint(element, element.childNodes.length) <= 0

export { textRangeOf }
export type { TextPiece, TextRange }
