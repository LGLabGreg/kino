'use client'

import { buttonVariants } from '@/registry/components/kino/button'
import {
  followPointer,
  highlightClassName,
  itemMatching,
  sunkClassName,
} from '@/registry/lib/highlight'
import {
  type MenuForm,
  MenuFormContext,
  type MenuRowChange,
  MenuRowContent,
  RowIcon,
  rowAttributes,
  useHeldState,
} from '@/registry/lib/menu-form'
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
import type { ChangeDetails } from '@ui-sdk/core'
import { mergeProps, type PartProps, renderElement } from '@ui-sdk/react/primitive'
import {
  Toggle as TogglePrimitive,
  ToggleGroup as ToggleGroupPrimitive,
  ToggleIcon as ToggleIconPrimitive,
  type TogglePressedChangeReason,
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
  useId,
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
      cn(
        'border-foreground/15 dark:border-foreground/25',
        // Left out once pressed: the dark fill would win over the sunk grey.
        !pressed && 'bg-background dark:bg-input/30',
      ),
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

/** A Toggle group drawn as menu rows: how its toggles read and set its value there. */
const GroupRowsContext = createContext<{
  value: readonly string[]
  disabled: boolean
  set: (value: string, pressed: boolean, details: MenuRowChange) => void
} | null>(null)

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

/** A press of the toggle, or of its row in a Toolbar's More menu. */
type TogglePressedChange = ChangeDetails<TogglePressedChangeReason> | MenuRowChange

// Two states only: ui-sdk's `"mixed"` has no look here, and a More menu's checkbox row can't show it.
type ToggleProps = Omit<
  TogglePrimitiveProps,
  'children' | 'pressed' | 'defaultPressed' | 'onPressedChange'
> & {
  pressed?: boolean
  defaultPressed?: boolean
  onPressedChange?: (pressed: boolean, details: TogglePressedChange) => void
}

/**
 * A lone toggle's pressed state. In a Toolbar item the Toolbar holds it, so it
 * stays as it was when the toggle moves to the More menu and back.
 */
function useTogglePressed({
  value,
  pressed,
  defaultPressed = false,
  onPressedChange,
  'aria-label': label,
}: ToggleProps) {
  const held = useHeldState(`toggle/${value ?? label ?? ''}`, defaultPressed)
  return {
    held: held.held,
    pressed: pressed ?? held.value,
    change: (next: boolean, details: TogglePressedChange) => {
      // Passed on as it comes: its `cancel()` keeps the toggle as it was.
      onPressedChange?.(next, details)
      if (!details.canceled && pressed === undefined) held.set(next)
    },
  }
}

function Toggle({
  className,
  variant,
  size,
  children,
  ...props
}: ToggleProps & {
  /** Outline beside other outline controls, as in a Toolbar. A toggle in a group takes the group's look. */
  variant?: ToggleVariant
  /** Its height and shape. A toggle in a group takes the group's. */
  size?: ToggleSize
  children?: ReactNode
}) {
  const form = use(MenuFormContext)
  const groupSize = use(ToggleGroupSizeContext)
  const ownVariant = variant ?? use(ToggleVariantContext)
  const state = useTogglePressed(props)
  if (form)
    return (
      <ToggleRow menu={form} {...props}>
        {children}
      </ToggleRow>
    )
  const inGroup = groupSize !== null
  const ownSize = size ?? 'default'
  const { onPressedChange, ...rest } = props
  // In a group the group holds the value; in a Toolbar item the Toolbar holds it.
  const held =
    !inGroup && state.held
      ? {
          pressed: state.pressed,
          defaultPressed: undefined,
          onPressedChange: state.change,
        }
      : { onPressedChange: onPressedChange as TogglePrimitiveProps['onPressedChange'] }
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
      // A lone toggle can be drawn as a row of a Toolbar's More menu; a group's are the group's rows.
      data-menu-row={inGroup ? undefined : ''}
      {...rest}
      {...held}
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

/**
 * A toggle in a Toolbar's More menu: a checkbox row, alone or in a group. Its
 * icon stays still, beside the row's tick that shows the state.
 */
function ToggleRow({
  menu: form,
  children,
  ...props
}: ToggleProps & { menu: MenuForm; children?: ReactNode }) {
  const group = use(GroupRowsContext)
  const own = useTogglePressed(props)
  const id = useId()
  const { value, disabled, 'aria-label': label } = props
  const inGroup = group && value !== undefined
  const on = inGroup ? group.value.includes(value) : own.pressed
  return (
    <form.CheckboxItem
      {...rowAttributes(props)}
      value={value ?? id}
      checked={on}
      onCheckedChange={(next, details) =>
        inGroup ? group.set(value, next, details) : own.change(next, details)
      }
      disabled={disabled || group?.disabled}
    >
      <PressedContext value={on}>
        <MenuRowContent form={form} label={label}>
          {children}
        </MenuRowContent>
      </PressedContext>
    </form.CheckboxItem>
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
  const pressed = use(PressedContext)
  const form = use(MenuFormContext)
  // A row's tick shows the state, so its icon is the pressed one, still.
  if (form) return <RowIcon form={form}>{pressedIcon}</RowIcon>
  return (
    // ui-sdk's part hides the icon from screen readers; the roll draws it.
    <ToggleIconPrimitive className='contents' {...props}>
      <SwapIcon on={pressed} onIcon={pressedIcon}>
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
  const form = use(MenuFormContext)
  const state = useGroupValue(props)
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
    const stopRow = revealInRow(scroller, { item: TOGGLE })
    return () => {
      stopHover()
      stopRow()
    }
  }, [])

  if (form) {
    return (
      <ToggleGroupRows<Value> menu={form} {...props}>
        {children}
      </ToggleGroupRows>
    )
  }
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
            orientation === 'horizontal' && 'scrollbar-none overflow-x-auto',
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
            // The group can be drawn as rows of a Toolbar's More menu.
            data-menu-row=''
            {...(state.held && {
              value: state.value,
              defaultValue: undefined,
              onValueChange: state.change,
            })}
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

type ToggleGroupProps<Value extends string> = Omit<
  ComponentProps<typeof ToggleGroupPrimitive<Value>>,
  'className' | 'children'
>

/**
 * A group's value. In a Toolbar item the Toolbar holds it, so it stays as it
 * was when the group moves to the More menu and back.
 */
function useGroupValue<Value extends string>({
  value,
  defaultValue,
  onValueChange,
  'aria-label': label,
}: ToggleGroupProps<Value>) {
  const held = useHeldState<readonly Value[]>(
    `toggle-group/${label ?? ''}`,
    defaultValue ?? [],
  )
  return {
    held: held.held,
    value: [...(value ?? held.value)],
    change: (next: Value[], details: MenuRowChange) => {
      // Passed on as it comes: its `cancel()` keeps the group as it was.
      onValueChange?.(next, details)
      if (!details.canceled && value === undefined) held.set(next)
    },
  }
}

/**
 * A Toggle group in a Toolbar's More menu: a group of checkbox rows, on the
 * group's own value and callback. A single pick checks one row at a time, and
 * clears when its row is unchecked, unless the group isn't `deselectable`.
 */
function ToggleGroupRows<Value extends string>({
  menu: form,
  children,
  ...props
}: ToggleGroupProps<Value> & { menu: MenuForm; children?: ReactNode }) {
  const { value, change } = useGroupValue(props)
  const { multiple = false, deselectable = true } = props
  return (
    <form.Group aria-label={props['aria-label']}>
      <GroupRowsContext
        value={{
          value,
          disabled: props.disabled ?? false,
          set: (item, pressed, details) => {
            if (multiple) {
              change(
                pressed
                  ? [...value, item as Value]
                  : value.filter((each) => each !== item),
                details,
              )
            } else if (pressed || deselectable) {
              change(pressed ? [item as Value] : [], details)
            }
          },
        }}
      >
        {children}
      </GroupRowsContext>
    </form.Group>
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
export type { TogglePressedChange, ToggleSize, ToggleVariant }
