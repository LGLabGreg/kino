/*
 * Whether a press on a link stays the page's, or the browser opens the link
 * somewhere else. A Breadcrumb's menu, the Sidebar's Drawer, a form's guard
 * on leaving and a screen's moves all ask it.
 */

type LinkPress = Pick<
  MouseEvent,
  'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'
>

/** What the link says about where it opens: an `<a>`. */
type PressedLink = { target: string; hasAttribute: (name: string) => boolean }

/** Whether a press opens its link in a new tab or window, or downloads it. */
export function opensElsewhere(press: LinkPress, link?: PressedLink) {
  return (
    press.button !== 0 ||
    press.metaKey ||
    press.ctrlKey ||
    press.shiftKey ||
    press.altKey ||
    (link !== undefined &&
      ((link.target !== '' && link.target !== '_self') || link.hasAttribute('download')))
  )
}

/** The link an event landed on or inside, if any. */
export function linkAt(target: EventTarget | null) {
  return target instanceof Element
    ? (target.closest<HTMLAnchorElement>('a[href]') ?? undefined)
    : undefined
}

/** The same-site link a plain press landed on. Any other press, and a link that opens elsewhere or downloads, is the browser's. */
export function linkPressed(event: LinkPress & Pick<MouseEvent, 'target'>) {
  const link = linkAt(event.target)
  return link && link.origin === window.location.origin && !opensElsewhere(event, link)
    ? link
    : null
}
