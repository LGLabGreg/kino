'use client'

import { buttonVariants } from '@/registry/components/kino/button'
import {
  followPointer,
  highlightClassName,
  itemMatching,
  sunkClassName,
} from '@/registry/lib/highlight'
import {
  pillBackdropClassName,
  pillItemClassName,
  pillItemLayout,
  pillRowClassName,
  pillTrackClassName,
} from '@/registry/lib/pill'
import { mergeRefs } from '@/registry/lib/refs'
import { revealInRow } from '@/registry/lib/scroll'
import { SwapIcon } from '@/registry/lib/swap'
import { mergeProps, type PartProps, renderElement } from '@ui-sdk/react/primitive'
import {
  Toggle as TogglePrimitive,
  ToggleGroup as ToggleGroupPrimitive,
  ToggleIcon as ToggleIconPrimitive,
  type ToggleState,
} from '@ui-sdk/react/toggle'
import type { VariantProps } from 'class-variance-authority'
import {
  Children,
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useEffect,
  useMemo,
  useRef,
} from 'react'

import { cn } from '@/lib/utils'

type ToggleSize = NonNullable<VariantProps<typeof buttonVariants>['size']>
type ToggleVariant = 'default' | 'outline'

// The sizes are the Button's: an icon size is square and presses as deep as an
// icon Button, and a short label is never narrower than that.
const toggleMinWidth: Record<ToggleSize, string> = {
  xs: 'min-w-(--control-height-xs)',
  sm: 'min-w-(--control-height-sm)',
  default: 'min-w-(--control-height)',
  lg: 'min-w-(--control-height-lg)',
  'icon-xs': '',
  'icon-sm': '',
  icon: '',
  'icon-lg': '',
}

/**
 * A lone toggle's classes, pressed or not. Pressed, it sinks into a grey a
 * step deeper than its hover, its ink goes from muted to full and its label
 * to medium: the primary fill stays for an action. Its box is the same
 * pressed or not; the label's width is held by `Toggle`, with `ToggleLabel`.
 */
function toggleVariants({
  pressed = false,
  variant = 'default',
  size = 'default',
}: {
  pressed?: boolean
  variant?: ToggleVariant | null
  size?: ToggleSize | null
} = {}) {
  return cn(
    buttonVariants({ variant: 'ghost', size: size ?? 'default' }),
    toggleMinWidth[size ?? 'default'],
    variant === 'outline' &&
      'border-foreground/15 bg-background dark:border-foreground/25 dark:bg-input/30',
    pressed
      ? cn(
          sunkClassName,
          // A step deeper again under the pointer, never back to the hover grey.
          'font-medium text-foreground not-data-disabled:hover:bg-foreground/14 dark:not-data-disabled:hover:bg-foreground/22',
          // Forced colours drop the fill, so a pressed toggle takes the system's own, hovered or not.
          'forced-colors:bg-[Highlight]! forced-colors:text-[HighlightText]! forced-colors:forced-color-adjust-none forced-colors:focus-visible:outline-[CanvasText]',
        )
      : // Not the muted colour: in dark mode it sits too near full ink to tell an icon's two states apart.
        // Mixed with the page rather than see-through, so an emoji keeps its colours.
        'font-normal text-[color-mix(in_oklab,var(--foreground)_60%,var(--background))] not-data-disabled:hover:text-foreground dark:text-[color-mix(in_oklab,var(--foreground)_50%,var(--background))] dark:not-data-disabled:hover:text-foreground',
  )
}

const TOGGLE = '[data-slot=toggle]'

/** Whether the toggle around it is pressed, for its icon. */
const PressedContext = createContext(false)

/** The size a group gives the toggles in it, or null outside one. */
const ToggleGroupSizeContext = createContext<ToggleSize | null>(null)

/** The variant a lone toggle takes unless given one: outline in a Toolbar, beside its outline buttons. */
const ToggleVariantContext = createContext<ToggleVariant>('default')

/**
 * A toggle in a group: an item of the pill track, as a Segmented control's,
 * its label medium in every state. Several can be pressed, so each draws its
 * own key, which fades in and out where it is.
 */
const groupItemClassName = cn(
  pillItemLayout,
  pillItemClassName,
  'shrink-0 transition-[color,background-color,box-shadow] duration-(--motion-press-duration) ease-(--motion-press-fade-easing)',
  'in-data-[orientation=vertical]:justify-start',
  'data-pressed:bg-(--pill-key) data-pressed:text-foreground data-pressed:not-focus-visible:ring-1 data-pressed:not-focus-visible:ring-(--pill-edge) data-pressed:shadow-xs dark:data-pressed:shadow-none',
  '[@media(hover:hover)]:not-data-disabled:data-pressed:not-focus-visible:hover:ring-foreground/18',
  'forced-colors:data-pressed:bg-[Highlight] forced-colors:data-pressed:text-[HighlightText] forced-colors:data-pressed:forced-color-adjust-none',
)

// The group's size sets the height its track and items are drawn from, as a Button's sets its own.
const groupSizeClassName: Record<ToggleSize, string> = {
  xs: "[--pill-height:var(--control-height-xs)] text-xs [&_svg:not([class*='size-'])]:size-3.5",
  sm: '[--pill-height:var(--control-height-sm)]',
  default: '',
  lg: '[--pill-height:var(--control-height-lg)]',
  'icon-xs':
    "[--pill-height:var(--control-height-xs)] text-xs [&_svg:not([class*='size-'])]:size-3.5",
  'icon-sm': '[--pill-height:var(--control-height-sm)]',
  icon: '',
  'icon-lg': '[--pill-height:var(--control-height-lg)]',
}

type TogglePrimitiveProps = ComponentProps<typeof TogglePrimitive>

function Toggle({
  className,
  variant,
  size,
  children,
  ...props
}: Omit<TogglePrimitiveProps, 'children'> & {
  /** Outline beside other outline controls, as in a Toolbar. A toggle in a group takes the group's look. */
  variant?: ToggleVariant
  /** Its height and shape. A toggle in a group takes the group's. */
  size?: ToggleSize
  children?: ReactNode
}) {
  const groupSize = use(ToggleGroupSizeContext)
  const inGroup = groupSize !== null
  const ownSize = size ?? 'default'
  const ownVariant = variant ?? use(ToggleVariantContext)
  return (
    <TogglePrimitive
      // ui-sdk takes `className` as a function of state too, so this one keeps that type.
      className={(state: ToggleState) =>
        cn(
          inGroup
            ? cn(
                groupItemClassName,
                // A square at the track's height less its inset.
                groupSize.startsWith('icon') &&
                  'w-[calc(var(--pill-height,var(--control-height))_-_6px)] px-0 in-data-[orientation=vertical]:justify-center',
              )
            : toggleVariants({
                pressed: state.pressed,
                variant: ownVariant,
                size: ownSize,
              }),
          typeof className === 'function' ? className(state) : className,
        )
      }
      {...props}
    >
      {(state: ToggleState) => (
        <PressedContext value={state.pressed}>
          {/* A group's labels are medium in every state, so only a lone toggle's reserve their width. */}
          {inGroup ? children : reserveWeight(children)}
        </PressedContext>
      )}
    </TogglePrimitive>
  )
}

/** Each run of bare text among `children` in a `ToggleLabel`, so it turns medium in a width it already has. */
function reserveWeight(children: ReactNode) {
  return Children.map(children, (child) =>
    (typeof child === 'string' && child.trim() !== '') || typeof child === 'number' ? (
      <ToggleLabel>{child}</ToggleLabel>
    ) : (
      child
    ),
  )
}

/**
 * Text in a toggle that turns medium when it's pressed, in the width the
 * medium text takes, so nothing beside it moves. A toggle does this itself
 * for bare text among its children; give it text that sits in an element,
 * such as a reaction's count.
 */
function ToggleLabel({
  className,
  children,
  render,
  ...props
}: Omit<PartProps<'span'>, 'className' | 'children'> & {
  className?: string
  /** Text only: it is drawn twice, the second unseen. */
  children?: string | number
}) {
  return renderElement(
    'span',
    mergeProps(
      {
        'data-toggle-label': '',
        className: cn('inline-grid justify-items-center', className),
        children: (
          <>
            <span className='col-start-1 row-start-1'>{children}</span>
            {/* The medium text, unseen and unheard: it only holds the width. */}
            <span aria-hidden className='invisible col-start-1 row-start-1 font-medium'>
              {children}
            </span>
          </>
        ),
      },
      props,
    ),
    render,
  )
}

/**
 * The toggle's icon: `children` at rest and `pressedIcon` while pressed. The
 * one leaving rolls up and the one arriving rises from below, as a Button's
 * icon does, so the toggle shows what it turned into.
 */
function ToggleIcon({
  pressedIcon,
  children,
  ...props
}: Omit<ComponentProps<typeof ToggleIconPrimitive>, 'children' | 'className'> & {
  pressedIcon: ReactNode
  children: ReactNode
}) {
  return (
    // ui-sdk's part hides the icon from screen readers; the roll draws it.
    <ToggleIconPrimitive className='contents' {...props}>
      <SwapIcon on={use(PressedContext)} onIcon={pressedIcon}>
        {children}
      </SwapIcon>
    </ToggleIconPrimitive>
  )
}

/**
 * Toggles in a track, as a Segmented control's options, pressed one at a time
 * or several at once: a backdrop glides between them under the pointer, and
 * each pressed one is a raised key. `size` sets the track's height, as a
 * Button's size sets its own. A row wider than its column scrolls, its edges
 * fading, as the Segmented control's does; a column grows down the page.
 */
function ToggleGroup<Value extends string>({
  ref,
  size = 'default',
  orientation = 'horizontal',
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof ToggleGroupPrimitive<Value>>, 'className' | 'children'> & {
  size?: ToggleSize
  className?: string
  children?: ReactNode
}) {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const groupRef = useRef<HTMLDivElement>(null)
  const refs = useMemo(() => mergeRefs(groupRef, ref), [ref])
  const backdropRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const scroller = scrollerRef.current
    const group = groupRef.current
    if (!scroller || !group || !backdropRef.current) return
    // One backdrop for the whole track, so it glides from toggle to toggle.
    const stopHover = followPointer(group, backdropRef.current, {
      itemOf: itemMatching(group, TOGGLE),
      focus: true,
    })
    const stopRow = revealInRow(scroller, { item: TOGGLE, fade: '--toggle-group-fade' })
    return () => {
      stopHover()
      stopRow()
    }
  }, [])

  return (
    <ToggleGroupSizeContext value={size}>
      <div
        data-slot='toggle-group-track'
        className={cn(
          pillTrackClassName,
          groupSizeClassName[size],
          'w-fit max-w-full',
          className,
        )}
      >
        <div
          ref={scrollerRef}
          data-slot='toggle-group-scroller'
          className={cn(
            'min-w-0',
            orientation === 'horizontal' &&
              'scrollbar-none overflow-x-auto [mask-image:linear-gradient(to_right,transparent,black_var(--toggle-group-fade-left,0px),black_calc(100%-var(--toggle-group-fade-right,0px)),transparent)]',
          )}
        >
          <ToggleGroupPrimitive<Value>
            ref={refs}
            orientation={orientation}
            className={cn(
              pillRowClassName,
              'relative isolate flex w-max min-w-full data-[orientation=vertical]:w-auto data-[orientation=vertical]:flex-col data-[orientation=vertical]:items-stretch',
            )}
            {...props}
          >
            {children}
            <span
              ref={backdropRef}
              aria-hidden
              data-slot='toggle-group-backdrop'
              className={cn(highlightClassName, pillBackdropClassName)}
            />
          </ToggleGroupPrimitive>
        </div>
      </div>
    </ToggleGroupSizeContext>
  )
}

export {
  Toggle,
  ToggleGroup,
  ToggleIcon,
  ToggleLabel,
  ToggleVariantContext,
  toggleVariants,
}
export type { ToggleSize, ToggleVariant }
