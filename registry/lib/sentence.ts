/**
 * A label as the middle of a sentence: `Postal code` becomes `postal code`
 * and `Run SQL` becomes `run SQL`, while a word written in capitals, such as
 * `ZIP code` or `SQL query`, keeps them.
 */
function inSentence(label: string): string {
  return /^\p{Lu}\p{Ll}/u.test(label) ? label[0]!.toLowerCase() + label.slice(1) : label
}

/** Words as a sentence or a label starts with them, in `locale`'s capitals: yesterday becomes Yesterday. */
function capitalise(text: string, locale?: string): string {
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1)
}

/** Text to search in, or for, with its case and accents aside: `Tomás` becomes `tomas`. */
function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

export { capitalise, foldText, inSentence }
