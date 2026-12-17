/** A link's address when it is one a page may open: web, mail, phone or relative, never `javascript:` or `data:`. */
export function safeHref(href: string): string | null {
  // Read as a browser reads it, which drops tabs and line breaks and trims spaces and controls at the ends.
  const read = href.replace(/[\t\n\r]/g, '')
  let start = 0
  let end = read.length
  while (start < end && read.charCodeAt(start) <= 32) start++
  while (end > start && read.charCodeAt(end - 1) <= 32) end--
  const address = read.slice(start, end)
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(address)?.[1]?.toLowerCase()
  if (!scheme) return address
  return ['http', 'https', 'mailto', 'tel'].includes(scheme) ? address : null
}

/**
 * The address typed or pasted text makes, or null when it makes none: a bare
 * domain such as `kinoui.com/docs` gains `https://`, an email `mailto:`, and
 * an address a page mustn't open, such as `javascript:`, gives null.
 */
export function typedHref(text: string): string | null {
  const typed = text.trim()
  if (typed === '' || /\s/.test(typed)) return null
  const scheme = /^[a-z][a-z\d+.-]*:/i.test(typed)
  const domain =
    !scheme && !/^[/#?.]/.test(typed) && /^[^/@]+\.[a-z]{2,}(?:[/:?#]|$)/i.test(typed)
  const email = !scheme && !domain && /^[^/@:]+@[^/@]+\.[a-z]{2,}$/i.test(typed)
  return safeHref(domain ? `https://${typed}` : email ? `mailto:${typed}` : typed)
}

/** An address as people read it: no scheme, no `www.` and no trailing slash, `github.com/rmoreno`. */
export function addressOf(href: string): string {
  return href
    .trim()
    .replace(/^[a-z][a-z\d+.-]*:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/+$/, '')
}
