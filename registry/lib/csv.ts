/** What stands between two cells of a row. */
type CsvSeparator = ',' | ';' | '\t' | '|'

type CsvRow = {
  /** The row's number as a spreadsheet shows it, from 1. */
  number: number
  /** As many as the row has in the file: a short row has fewer than `width`. */
  cells: string[]
}

type CsvFile = {
  rows: CsvRow[]
  /** The cells in the widest row. */
  width: number
  separator: CsvSeparator
  /** A quote that never closes, and the row it opened on: the rows after it can't be trusted. */
  problem: { kind: 'unclosed-quote'; row: number } | null
}

const SEPARATORS: readonly CsvSeparator[] = [',', ';', '\t', '|']

/** How many rows tell which separator a file uses. */
const SAMPLE = 20

/** Excel's own first line, such as `sep=;`, which names the separator and holds no data. */
const SEPARATOR_LINE = /^sep=([,;\t|])(?:\r\n|\r|\n|$)/i

/**
 * The rows of a CSV file's text. A row with nothing in its cells, such as the
 * `,,,` a spreadsheet leaves at its end, is left out but counted, so each row
 * keeps the number a spreadsheet gives it. Without a `separator`, the
 * file's own `sep=` line names it, else its first rows do. A `sep=` line is
 * never a row, a `separator` given or not. The `'` that `csvOf` puts before a
 * formula is taken off.
 */
function readCsv(text: string, options: { separator?: CsvSeparator } = {}): CsvFile {
  const line = SEPARATOR_LINE.exec(text)
  const body = line ? text.slice(line[0].length) : text
  const separator =
    options.separator ?? (line?.[1] as CsvSeparator | undefined) ?? separatorOf(body)
  const { rows, problem } = readRows(body, separator, line ? 2 : 1)
  return {
    rows,
    width: rows.reduce((widest, row) => Math.max(widest, row.cells.length), 0),
    separator,
    problem,
  }
}

function readRows(
  text: string,
  separator: CsvSeparator,
  firstNumber: number,
  limit = Infinity,
): Pick<CsvFile, 'rows' | 'problem'> {
  const rows: CsvRow[] = []
  const breaks = new RegExp(separator === '|' ? '[|\\r\\n]' : `[${separator}\\r\\n]`, 'g')
  /** Where the cell's plain text ends: at a separator, a line end or the file's end. */
  const endFrom = (from: number) => {
    breaks.lastIndex = from
    return breaks.exec(text)?.index ?? text.length
  }
  let number = firstNumber
  let at = 0
  while (at < text.length && rows.length < limit) {
    const cells: string[] = []
    for (;;) {
      let cell = ''
      if (text[at] === '"') {
        const quoted = readQuoted(text, at)
        if (!quoted) {
          cells.push(plain(text.slice(at + 1).replaceAll('""', '"')))
          rows.push({ number, cells })
          return { rows, problem: { kind: 'unclosed-quote', row: number } }
        }
        cell = quoted.text
        at = quoted.end
      }
      const end = endFrom(at)
      cells.push(plain(cell + text.slice(at, end)))
      at = end
      if (text[at] !== separator) break
      at++
    }
    if (cells.some((cell) => cell.trim() !== '')) rows.push({ number, cells })
    at += text.startsWith('\r\n', at) ? 2 : 1
    number++
  }
  return { rows, problem: null }
}

/** The text inside the quote that opens at `at`, and where it ends, past its closing quote. Null when it never closes. */
function readQuoted(text: string, at: number): { text: string; end: number } | null {
  let close = text.indexOf('"', at + 1)
  while (close !== -1 && text[close + 1] === '"') close = text.indexOf('"', close + 2)
  if (close === -1) return null
  return { text: text.slice(at + 1, close).replaceAll('""', '"'), end: close + 1 }
}

/** A cell without the `'` that `csvOf` puts before a formula. */
function plain(cell: string): string {
  return /^'[=+\-@\t\r]/.test(cell) ? cell.slice(1) : cell
}

/**
 * The separator that splits the most of a file's first rows into the same
 * number of cells, then the one that gives the most cells, else a comma.
 */
function separatorOf(text: string): CsvSeparator {
  let best = { separator: SEPARATORS[0]!, share: 0, width: 0 }
  for (const separator of SEPARATORS) {
    const { rows } = readRows(text, separator, 1, SAMPLE)
    const counts = new Map<number, number>()
    for (const { cells } of rows)
      counts.set(cells.length, (counts.get(cells.length) ?? 0) + 1)
    for (const [width, count] of counts) {
      const share = count / rows.length
      if (
        width > 1 &&
        (share > best.share || (share === best.share && width > best.width))
      )
        best = { separator, share, width }
    }
  }
  return best.separator
}

/**
 * A file's bytes as text: by its byte order mark, else as UTF-8, else, where
 * the bytes aren't UTF-8, as the windows-1252 that older Excel writes.
 */
function csvText(bytes: ArrayBuffer): string {
  const [first, second, third] = new Uint8Array(bytes)
  if (first === 0xff && second === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (first === 0xfe && second === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  if (first === 0xef && second === 0xbb && third === 0xbf)
    return new TextDecoder('utf-8').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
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

export { csvOf, csvText, readCsv, type CsvFile, type CsvRow, type CsvSeparator }
