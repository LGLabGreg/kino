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
