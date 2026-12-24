'use client'

import { useFocusWithin } from '@/registry/lib/focus-within'
import { usePointsWithMouse } from '@/registry/lib/roomy'
import { mergeProps, type PartProps, renderElement } from '@ui-sdk/react/primitive'
import { type MouseEvent, useEffect, useState } from 'react'

import { cn } from '@/lib/utils'

/*
 * A bar docked above a phone's keyboard, such as an editor's formatting bar,
 * where the system's own selection menu takes the room over the text. It
 * rests at the bottom of its scroller and, while the keyboard covers where
 * it rests, rises above the keyboard on the `layout` role; while the page
 * pans under the keyboard it follows at once. It shows only on a touch
 * screen while focus is inside what it serves or the dock, so a mouse keeps
 * whatever the part shows instead, and a press on it leaves focus, and the
 * keyboard, where they are.
 */

/** Where the dock rests and what the keyboard leaves of the screen, in px from the layout viewport's top. */
interface DockPlace {
  /** The bottom of the dock where it rests, before it rises. */
  restBottom: number
  /** The visual viewport's height, which the keyboard shortens. */
  height: number
  /** How far the visual viewport is scrolled down the layout viewport. */
  offsetTop: number
}

function KeyboardDock({
  for: served,
  className,
  render,
  ...props
}: Omit<PartProps<'div'>, 'className'> & {
  className?: string
  /** What the dock serves: it shows while focus is inside this or the dock. */
  for: HTMLElement | null
}) {
  const [dock, setDock] = useState<HTMLElement | null>(null)
  const mouse = usePointsWithMouse()
  const focusedServed = useFocusWithin(served)
  const focusedDock = useFocusWithin(dock)
  const shown = !mouse && (focusedServed || focusedDock)

  useEffect(() => {
    const viewport = window.visualViewport
    if (!shown || !viewport || !dock) return undefined
    let frame = 0
    const follow = (panning: boolean) => {
      cancelAnimationFrame(frame)
      dock.toggleAttribute('data-following', panning)
      if (panning)
        frame = requestAnimationFrame(() => dock.removeAttribute('data-following'))
      const box = dock.getBoundingClientRect()
      const inset = keyboardInsetOf({
        restBottom: box.bottom - translateYOf(getComputedStyle(dock).translate),
        height: viewport.height,
        offsetTop: viewport.offsetTop,
      })
      dock.style.setProperty('--keyboard-inset', `${inset}px`)
    }
    const resize = () => follow(false)
    const pan = () => follow(true)
    follow(true)
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', pan)
    return () => {
      cancelAnimationFrame(frame)
      viewport.removeEventListener('resize', resize)
      viewport.removeEventListener('scroll', pan)
    }
  }, [shown, dock])

  return renderElement(
    'div',
    mergeProps(
      {
        ref: setDock,
        'data-keyboard-dock': '',
        hidden: !shown,
        onMouseDown: keepFocus,
        className: cn(
          // A bar on the page's own surface, with a line over it, across the editor's width.
          'bg-background p-(--cell-padding) border-t border-line',
          'sticky bottom-0 z-10 -translate-y-(--keyboard-inset,0px) transition-[translate] duration-(--motion-layout-duration) ease-(--motion-layout-easing) data-following:transition-none motion-reduce:transition-none',
          className,
        ),
      },
      props,
    ),
    render,
  )
}

/** A press on the dock leaves focus where it is, so the keyboard stays open; one on a text box inside it moves focus there. */
function keepFocus(event: MouseEvent<HTMLElement>) {
  const target = event.target
  if (target instanceof Element && target.closest('input, textarea, [contenteditable]'))
    return
  event.preventDefault()
}

/** How far the dock rises to sit on the keyboard, in whole px: what the keyboard covers below where it rests, never below 0. */
function keyboardInsetOf({ restBottom, height, offsetTop }: DockPlace): number {
  return Math.max(0, Math.round(restBottom - (offsetTop + height)))
}

/** The `y` of a computed `translate`, in px: `none`, `x` or `x y`. */
function translateYOf(translate: string): number {
  const [, y] = translate.split(' ')
  return y ? Number.parseFloat(y) || 0 : 0
}

export { KeyboardDock, keepFocus, keyboardInsetOf, translateYOf }
export type { DockPlace }
