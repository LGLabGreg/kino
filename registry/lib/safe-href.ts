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
