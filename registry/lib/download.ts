/**
 * Saves `blob` as a file named `name`, such as `invoices.csv`. The file is
 * made only when asked, so its contents sit in no link on the page.
 */
export function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // Once the download has started: revoked at once, some browsers cancel it.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Saves `text` as a file named `name`, such as `recovery-codes.txt`. */
export function downloadText(
  name: string,
  text: string,
  type = 'text/plain;charset=utf-8',
) {
  downloadBlob(name, new Blob([text], { type }))
}

/**
 * Saves the file at `src`, named by `name` from its media type. A link's
 * `download` holds only on the page's own origin, and elsewhere the browser
 * follows it away from the page, so the bytes are fetched first; where the
 * host refuses that, the file opens in a new tab, from which it can be saved.
 */
export async function downloadUrl(src: string, name: (mediaType: string) => string) {
  try {
    const response = await fetch(src)
    if (!response.ok) throw new Error(String(response.status))
    const blob = await response.blob()
    downloadBlob(name(blob.type), blob)
  } catch {
    window.open(src, '_blank', 'noopener')
  }
}
