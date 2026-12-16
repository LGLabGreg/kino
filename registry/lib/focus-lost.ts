import { useEffect, useEffectEvent, useRef } from 'react'

/** Whether a person can reach the element: on the page, shown, not in an inert part of it and not disabled. */
export function reachable(element: Element) {
  return (
    element.isConnected &&
    element.checkVisibility({ visibilityProperty: true }) &&
    element.closest('[inert]') === null &&
    !element.matches(':disabled')
  )
}

/**
 * Whether focus was lost from `from`: it is still there, or has fallen to the
 * page, and `from` can no longer be reached, such as a control the change
 * removed, hid or turned off. The caller then hands it to what replaced it.
 */
export function focusLost(from: Element) {
  const active = document.activeElement
  if (active && active !== document.body && active !== from) return false
  return !reachable(from)
}

/**
 * Once a panel beside the page's content closes with focus inside it, or
 * with focus lost to the page, focus goes back to what had it as the panel
 * opened. With nothing to go back to, such as a panel the page opened while
 * nothing had focus, `fallback` places it. With `openerFirst` false, focus
 * always goes to `fallback`, the control for what the panel showed, such as
 * the row of a step picked from elsewhere.
 */
export function useFocusBack(
  open: boolean,
  inside: (element: Element) => boolean,
  fallback: () => void,
  { openerFirst = true }: { openerFirst?: boolean } = {},
) {
  const fromRef = useRef<HTMLElement | null>(null)
  const wasRef = useRef(open)
  const closed = useEffectEvent(() => {
    const active = document.activeElement
    if (active !== null && active !== active.ownerDocument.body && !inside(active)) return
    const from = fromRef.current
    if (openerFirst && from?.isConnected && !inside(from))
      from.focus({ preventScroll: true })
    else fallback()
  })
  useEffect(() => {
    if (wasRef.current === open) return
    wasRef.current = open
    if (!open) return closed()
    const active = document.activeElement
    // A press in Safari leaves focus on the body, as does an open with nothing focused.
    fromRef.current =
      active instanceof HTMLElement && active !== active.ownerDocument.body
        ? active
        : null
  }, [open])
}
