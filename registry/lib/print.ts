/*
 * Prints one block alone, through the `theme` item's print rules: the block is
 * marked `data-print-page` only while it prints, so the browser's own Print
 * prints the page as it is, and a block that isn't showing never empties a print.
 */

/**
 * Prints `block` alone, from the top of the page, in the light theme. Call it
 * from the block's Print button. In dark mode the page goes light while the
 * print dialog is open, so the theme's light colours and every `dark:` class
 * print as on a light screen, and it goes back once the print is done.
 */
function printBlock(block: HTMLElement) {
  const root = document.documentElement
  const dark = root.classList.contains('dark')
  const scheme = root.style.getPropertyValue('color-scheme')
  block.setAttribute('data-print-page', '')
  if (dark)
    switchTheme(() => {
      root.classList.remove('dark')
      root.style.setProperty('color-scheme', 'light')
    })
  window.addEventListener(
    'afterprint',
    () => {
      block.removeAttribute('data-print-page')
      if (!dark) return
      switchTheme(() => {
        root.classList.add('dark')
        if (scheme) root.style.setProperty('color-scheme', scheme)
        else root.style.removeProperty('color-scheme')
      })
    },
    { once: true },
  )
  window.print()
}

/**
 * Changes the theme with every transition held, so nothing fades from one
 * theme's colours to the other's: the print takes the new colours at once.
 */
function switchTheme(change: () => void) {
  const hold = document.createElement('style')
  hold.setAttribute('data-print-hold', '')
  hold.textContent = '*,*::before,*::after{transition:none!important}'
  document.head.append(hold)
  change()
  // Styles the page once with the transitions held, so they start from the new colours.
  document.documentElement.getBoundingClientRect()
  hold.remove()
}

export { printBlock }
