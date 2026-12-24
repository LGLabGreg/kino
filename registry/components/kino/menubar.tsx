'use client'

import { Menubar as MenubarPrimitive } from '@ui-sdk/react/menubar'
import type { ComponentProps, ReactNode } from 'react'

import { cn } from '@/lib/utils'

/*
 * A bar of menus, as an app's File, Edit and View: each one is a Menu, with
 * its MenuTrigger right inside the bar.
 */

/**
 * The bar. A trigger takes the muted fill under the pointer, with visible
 * focus and while its menu is open: at once, fading out on `exit`.
 */
function Menubar({
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof MenubarPrimitive>, 'className' | 'children'> & {
  className?: string
  children?: ReactNode
}) {
  return (
    <MenubarPrimitive
      className={cn(
        // The 2px inside the bar keeps the triggers' fill off its border and
        // leaves them at least 24px tall at every density.
        'bg-background flex h-(--control-height) items-center gap-0.5 rounded-(--list-radius) border p-0.5 shadow-xs',
        '*:data-[slot=menu-trigger]:focus-visible:ring-ring/50 *:data-[slot=menu-trigger]:flex *:data-[slot=menu-trigger]:h-full *:data-[slot=menu-trigger]:items-center *:data-[slot=menu-trigger]:rounded-(--item-radius) *:data-[slot=menu-trigger]:px-(--control-padding) *:data-[slot=menu-trigger]:text-sm *:data-[slot=menu-trigger]:font-medium *:data-[slot=menu-trigger]:select-none *:data-[slot=menu-trigger]:focus-visible:ring-3 *:data-[slot=menu-trigger]:focus-visible:outline-hidden',
        '*:data-[slot=menu-trigger]:transition-[color,background-color,box-shadow] *:data-[slot=menu-trigger]:duration-(--motion-exit-duration) *:data-[slot=menu-trigger]:ease-(--motion-exit-fade-easing) *:data-[slot=menu-trigger]:hover:bg-hover *:data-[slot=menu-trigger]:hover:transition-none *:data-[slot=menu-trigger]:focus-visible:bg-hover *:data-[slot=menu-trigger]:focus-visible:transition-none *:data-[slot=menu-trigger]:data-open:bg-hover *:data-[slot=menu-trigger]:data-open:transition-none',
        '*:data-[slot=menu-trigger]:forced-colors:hover:bg-[Highlight] *:data-[slot=menu-trigger]:forced-colors:hover:text-[HighlightText] *:data-[slot=menu-trigger]:forced-colors:hover:forced-color-adjust-none *:data-[slot=menu-trigger]:forced-colors:[&:is(:focus-visible,[data-open])]:bg-[Highlight] *:data-[slot=menu-trigger]:forced-colors:[&:is(:focus-visible,[data-open])]:text-[HighlightText] *:data-[slot=menu-trigger]:forced-colors:[&:is(:focus-visible,[data-open])]:forced-color-adjust-none',
        className,
      )}
      {...props}
    >
      {children}
    </MenubarPrimitive>
  )
}

export { Menubar }
