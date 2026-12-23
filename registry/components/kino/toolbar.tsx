'use client'

import { Button, buttonVariants } from '@/registry/components/kino/button'
import { ButtonGroup } from '@/registry/components/kino/button-group'
import { Input } from '@/registry/components/kino/input'
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from '@/registry/components/kino/menu'
import { separatorVariants } from '@/registry/components/kino/separator'
import { Spinner, useSpinner } from '@/registry/components/kino/spinner'
import { ToggleVariantContext } from '@/registry/components/kino/toggle'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import { followFlow } from '@/registry/lib/flow'
import {
  createHeldStore,
  HeldStateContext,
  type HeldStore,
  type MenuForm,
  MenuFormContext,
  MenuRowContent,
  RowIcon,
  rowAttributes,
  rowChildren,
} from '@/registry/lib/menu-form'
import { markMounted, mergeRefs } from '@/registry/lib/refs'
import {
  Toolbar as ToolbarPrimitive,
  ToolbarButton as ToolbarButtonPrimitive,
  ToolbarGroup as ToolbarGroupPrimitive,
  ToolbarInput as ToolbarInputPrimitive,
  ToolbarLink as ToolbarLinkPrimitive,
  ToolbarSeparator as ToolbarSeparatorPrimitive,
} from '@ui-sdk/react/toolbar'
import type { VariantProps } from 'class-variance-authority'
import {
  Children,
  type ComponentProps,
  createContext,
  Fragment,
  type MouseEventHandler,
  type ReactNode,
  use,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { cn } from '@/lib/utils'

/*
 * A row of Kino's own controls that Tab reaches once and the arrow keys move
 * through. Every item is the control it names, drawn and moving as it does
 * anywhere else: a Button, a Toggle, a Button group, a Toggle group, an Input.
 * A Toggle and a Toggle group join the toolbar on their own.
 */

type Orientation = 'horizontal' | 'vertical'

/** What an item does when the row runs out of room: `'item'` leaves for the More menu, `'keep'` stays. */
type OverflowKind = 'item' | 'keep' | 'separator'

/** The Menu's parts, which each item draws itself with in the More menu. */
const MENU_FORM: MenuForm = {
  Item: MenuItem,
  CheckboxItem: MenuCheckboxItem,
  Group: MenuGroup,
  Separator: MenuSeparator,
  Icon: MenuItemIcon,
}

const NONE_HIDDEN: ReadonlyMap<string, OverflowKind> = new Map()

const OrientationContext = createContext<Orientation>('horizontal')

// A Tooltip's hidden copy of its label, and what an open popup's trigger owns, aren't items.
const FLOW_ITEMS = ':not([aria-owns],[hidden])'

function Toolbar({
  ref,
  className,
  orientation = 'horizontal',
  overflow = 'wrap',
  size = 'default',
  children,
  ...props
}: Omit<
  ComponentProps<typeof ToolbarPrimitive>,
  'className' | 'orientation' | 'children'
> & {
  className?: string
  orientation?: Orientation
  /**
   * What happens when the row runs out of room: it wraps onto another line,
   * or the items at its end leave for a More menu at the end.
   */
  overflow?: 'wrap' | 'menu'
  /** The More button's size: `sm` in a row of `icon-sm` buttons, so the row keeps its height as it folds. */
  size?: 'default' | 'sm'
  children?: ReactNode
}) {
  const rowRef = useRef<HTMLDivElement>(null)
  const rowRefs = useMemo(() => mergeRefs(rowRef, markMounted, ref), [ref])
  const menu = overflow === 'menu'
  // The items in the More menu, each with what it is there.
  const [hidden, setHidden] = useState(NONE_HIDDEN)
  // A row that folds starts gliding once it has first been fitted, so nothing leaves on load.
  const [fitted, setFitted] = useState(!menu)
  // The state each item keeps for itself, held while it moves between the row and More.
  const [store] = useState(createHeldStore)
  const held = useHeldContexts(store)
  // While More is open its rows stay as they are, and the row's latest fit waits for it to close.
  const moreOpen = useRef(false)
  const latest = useRef<ReadonlyMap<string, OverflowKind> | null>(null)
  // What had focus as the row was last fitted, so focus on an item that left goes to More.
  const focused = useRef<Element | null>(null)
  const fold = (next: ReadonlyMap<string, OverflowKind>) => {
    const row = rowRef.current
    const active = row?.ownerDocument.activeElement
    focused.current = active && row?.contains(active) ? active : null
    setHidden((was) => (sameHidden(was, next) ? was : next))
  }
  // An item that changes width (a label, a spinner) moves the ones after it,
  // and once the row wraps, onto another line: they glide there.
  useEffect(() => {
    if (!fitted || !rowRef.current) return
    return followFlow(rowRef.current, FLOW_ITEMS)
  }, [fitted])
  // Before the first paint, so a row that starts too narrow never shows its overflow.
  useLayoutEffect(() => {
    if (!menu || !rowRef.current) return
    const stop = followOverflow(rowRef.current, orientation, (next) => {
      latest.current = next
      if (!moreOpen.current) fold(next)
    })
    setFitted(true)
    return stop
  }, [menu, orientation])
  useLayoutEffect(() => {
    const left = focused.current
    focused.current = null
    if (left && !left.isConnected)
      rowRef.current?.querySelector<HTMLElement>(':scope > [data-toolbar-more]')?.focus()
  }, [hidden])
  const items = menu ? Children.toArray(children) : []
  return (
    <OrientationContext value={orientation}>
      {/* A toggle in the row is outline, as its buttons are. */}
      <ToggleVariantContext value='outline'>
        <ToolbarPrimitive
          ref={rowRefs}
          orientation={orientation}
          className={cn(
            // A row that runs out of room wraps, so no control is ever out of reach.
            'relative isolate flex items-center gap-2 data-[orientation=vertical]:flex-col',
            // One line whose items keep their size, the end ones leaving for More.
            menu ? 'min-w-0 [&>*]:shrink-0' : 'flex-wrap',
            // Each item glides on `layout` (`followFlow`), fades in on `enter`
            // and keeps its own press, in one shorthand; one removed fades
            // where it was on `exit`.
            '[&>*]:[transition:translate_var(--motion-layout-duration)_var(--motion-layout-easing),opacity_var(--motion-enter-duration)_var(--motion-enter-easing),scale_var(--motion-press-duration)_var(--motion-press-easing),color_var(--motion-press-duration)_var(--motion-press-fade-easing),background-color_var(--motion-press-duration)_var(--motion-press-fade-easing),border-color_var(--motion-press-duration)_var(--motion-press-fade-easing),box-shadow_var(--motion-press-duration)_var(--motion-press-fade-easing)] [&>[data-flow=start]]:[transition:opacity_var(--motion-enter-duration)_var(--motion-enter-easing),scale_var(--motion-press-duration)_var(--motion-press-easing),color_var(--motion-press-duration)_var(--motion-press-fade-easing),background-color_var(--motion-press-duration)_var(--motion-press-fade-easing),border-color_var(--motion-press-duration)_var(--motion-press-fade-easing),box-shadow_var(--motion-press-duration)_var(--motion-press-fade-easing)] motion-reduce:[&>*]:[transition:opacity_var(--motion-enter-duration)_var(--motion-enter-easing),color_var(--motion-press-duration)_var(--motion-press-fade-easing),background-color_var(--motion-press-duration)_var(--motion-press-fade-easing),border-color_var(--motion-press-duration)_var(--motion-press-fade-easing),box-shadow_var(--motion-press-duration)_var(--motion-press-fade-easing)]',
            // One that arrives once the row has painted, an item back from More or More itself, fades in on `enter`.
            'data-mounted:[&>*]:starting:opacity-0',
            '[&>[data-leaving]]:opacity-0 [&>[data-leaving]]:[transition:opacity_var(--motion-exit-duration)_var(--motion-exit-easing),translate_var(--motion-layout-duration)_var(--motion-layout-easing)]',
            className,
          )}
          {...props}
        >
          {menu ? (
            <>
              {items.map((item) => {
                const key = keyOf(item)
                return (
                  <Fragment key={key}>
                    {/* Where each item starts, so it is measured while it's in the row. */}
                    <span hidden data-toolbar-item={key} />
                    {hidden.has(key) ? null : (
                      <HeldStateContext value={held(key)}>{item}</HeldStateContext>
                    )}
                  </Fragment>
                )
              })}
              {hidden.size > 0 ? (
                <ToolbarMore
                  size={size === 'sm' ? 'icon-sm' : 'icon'}
                  onOpenChange={(open) => {
                    moreOpen.current = open
                    if (!open && latest.current) fold(latest.current)
                  }}
                >
                  {menuRows(items, hidden).map((item) => (
                    <HeldStateContext key={keyOf(item)} value={held(keyOf(item))}>
                      {item}
                    </HeldStateContext>
                  ))}
                </ToolbarMore>
              ) : null}
            </>
          ) : (
            children
          )}
        </ToolbarPrimitive>
      </ToggleVariantContext>
    </OrientationContext>
  )
}

/** Each item's place in the store, the same object from render to render. */
function useHeldContexts(store: HeldStore) {
  const [contexts] = useState(() => new Map<string, { store: HeldStore; item: string }>())
  return (item: string) => {
    let context = contexts.get(item)
    if (!context) contexts.set(item, (context = { store, item }))
    return context
  }
}

/** Opens the items that left the row, as menu rows. */
function ToolbarMore({
  size,
  onOpenChange,
  children,
}: {
  size: 'icon' | 'icon-sm'
  onOpenChange: (open: boolean) => void
  children: ReactNode
}) {
  return (
    <Menu onOpenChange={(open) => onOpenChange(open)}>
      <MenuTrigger
        render={<ToolbarButton size={size} aria-label='More' data-toolbar-more='' />}
      >
        <IconPlaceholder
          lucide='EllipsisIcon'
          tabler='IconDots'
          hugeicons='MoreHorizontalIcon'
          phosphor='DotsThreeIcon'
          remixicon='RiMoreLine'
          aria-hidden
        />
      </MenuTrigger>
      <MenuContent align='end'>
        <MenuFormContext value={MENU_FORM}>{children}</MenuFormContext>
      </MenuContent>
    </Menu>
  )
}

/** The items that left, in order, with a line only between two runs of rows. */
function menuRows(items: ReactNode[], hidden: ReadonlyMap<string, OverflowKind>) {
  const rows: ReactNode[] = []
  let line: ReactNode = null
  for (const item of items) {
    const kind = hidden.get(keyOf(item))
    if (!kind) continue
    if (kind === 'separator') {
      if (rows.length) line = item
      continue
    }
    if (line) rows.push(line)
    line = null
    rows.push(item)
  }
  return rows
}

function keyOf(item: ReactNode) {
  return String((item as { key?: unknown }).key)
}

function sameHidden(
  a: ReadonlyMap<string, OverflowKind>,
  b: ReadonlyMap<string, OverflowKind>,
) {
  return a.size === b.size && [...a].every(([key, kind]) => b.get(key) === kind)
}

function ToolbarButton({
  className,
  variant = 'outline',
  size = 'default',
  loading,
  disabled,
  onClick,
  children,
  'aria-label': label,
  ...props
}: Omit<
  ComponentProps<typeof ToolbarButtonPrimitive>,
  'className' | 'render' | 'onClick'
> & {
  className?: string
  /** Runs on a click of the button, or of its row in the More menu, which a key or an agent's press clicks too. */
  onClick?: MouseEventHandler<HTMLElement>
} & VariantProps<typeof buttonVariants> & {
    /** As a Button's: blocks presses at once, and shows the spinner once it lasts 200ms. */
    loading?: boolean
  }) {
  const form = use(MenuFormContext)
  if (form) {
    return (
      <ButtonRow
        form={form}
        destructive={variant === 'destructive'}
        loading={loading}
        disabled={disabled}
        onClick={onClick}
        aria-label={label}
        {...rowAttributes(props)}
      >
        {rowChildren(children)}
      </ButtonRow>
    )
  }
  return (
    <ToolbarButtonPrimitive
      // Loading blocks presses as disabled does, and the toolbar's button says so.
      disabled={disabled || loading}
      onClick={onClick}
      aria-label={label}
      render={
        <Button variant={variant} size={size} loading={loading} className={className} />
      }
      // It can be drawn as a row of the More menu.
      data-menu-row=''
      {...props}
    >
      {children}
    </ToolbarButtonPrimitive>
  )
}

/**
 * A Toolbar button in the More menu: a row that runs its `onClick` with a real
 * click, whether a pointer, a key or an agent picks it. A loading one shows
 * the spinner in its icon's place, once it lasts 200ms, as the Button does.
 */
function ButtonRow({
  form,
  destructive,
  loading = false,
  disabled,
  onClick,
  children,
  'aria-label': label,
  ...props
}: Omit<ComponentProps<MenuForm['Item']>, 'onSelect' | 'onClick'> & {
  form: MenuForm
  loading?: boolean | null
  onClick?: MouseEventHandler<HTMLElement>
  'aria-label'?: string
}) {
  const rowRef = useRef<HTMLDivElement>(null)
  const replaying = useRef(false)
  const spinning = useSpinner(loading ?? false)
  const spinner = (
    <RowIcon form={form}>
      <Spinner />
    </RowIcon>
  )
  return (
    <form.Item
      ref={rowRef}
      {...props}
      destructive={destructive}
      disabled={disabled || loading || undefined}
      aria-busy={loading || undefined}
      onClick={onClick}
      onSelect={(event) => {
        // The click replayed below runs only `onClick`: the row has already been picked.
        if (replaying.current) return event.preventDefault()
        // A click runs `onClick` itself, as Enter and Space do; an agent's press replays one.
        if (event.type === 'click' || !onClick) return
        replaying.current = true
        try {
          rowRef.current?.click()
        } finally {
          replaying.current = false
        }
      }}
    >
      {spinning && label ? (
        <MenuRowContent form={form} label={label}>
          {spinner}
        </MenuRowContent>
      ) : (
        <>
          {spinning ? spinner : null}
          <MenuRowContent form={form} label={label}>
            {children}
          </MenuRowContent>
        </>
      )}
    </form.Item>
  )
}

/**
 * Joins its items as a Button group, slot included, so a Button inside sits
 * exactly as it does in one. It runs the way the toolbar does.
 */
function ToolbarGroup(props: ComponentProps<typeof ToolbarGroupPrimitive>) {
  const orientation = use(OrientationContext)
  const form = use(MenuFormContext)
  if (form)
    return (
      <form.Group aria-label={props['aria-label']}>
        {rowChildren(props.children)}
      </form.Group>
    )
  return (
    <ToolbarGroupPrimitive
      render={(groupProps) => <ButtonGroup {...groupProps} orientation={orientation} />}
      {...props}
    />
  )
}

/** The Separator's line, across the toolbar's whole height (or width, when it runs down). */
function ToolbarSeparator({
  className,
  ...props
}: Omit<ComponentProps<typeof ToolbarSeparatorPrimitive>, 'className'> & {
  className?: string
}) {
  const form = use(MenuFormContext)
  if (form) return <form.Separator />
  return (
    <ToolbarSeparatorPrimitive
      // The toolbar decides the line's orientation: across a row, it runs down.
      className={(state) =>
        cn(
          separatorVariants({ orientation: state.orientation }),
          'self-stretch',
          className,
        )
      }
      {...props}
    />
  )
}

/** A link drawn as a Button. */
function ToolbarLink({
  className,
  variant = 'outline',
  size = 'default',
  ...props
}: Omit<ComponentProps<typeof ToolbarLinkPrimitive>, 'className'> & {
  className?: string
} & VariantProps<typeof buttonVariants>) {
  const form = use(MenuFormContext)
  if (form) {
    const { href, target, rel, children, 'aria-label': label } = props
    return (
      <form.Item
        {...rowAttributes(props)}
        // oxlint-disable-next-line jsx-a11y/control-has-associated-label, jsx-a11y/anchor-has-content -- the row's words go inside it
        render={<a href={href} target={target} rel={rel} />}
      >
        <MenuRowContent form={form} label={label}>
          {children}
        </MenuRowContent>
      </form.Item>
    )
  }
  return (
    <ToolbarLinkPrimitive
      className={cn(buttonVariants({ variant, size }), className)}
      // It can be drawn as a row of the More menu.
      data-menu-row=''
      {...props}
    />
  )
}

/**
 * An Input whose text the arrow keys move through, leaving for the next item
 * once the caret is at that end. `className` goes to the box.
 */
function ToolbarInput({
  focusableWhenDisabled,
  ...props
}: Omit<ComponentProps<typeof Input>, 'render'> &
  Pick<ComponentProps<typeof ToolbarInputPrimitive>, 'focusableWhenDisabled'>) {
  return (
    <Input
      render={(inputProps) => (
        <ToolbarInputPrimitive
          {...inputProps}
          focusableWhenDisabled={focusableWhenDisabled}
        />
      )}
      {...props}
    />
  )
}

/*
 * Watches a row whose end leaves for the More menu: each item is measured
 * while it is in the row, from its `data-toolbar-item` mark to the next, and
 * the row is worked out again when it or any item changes size.
 */
function followOverflow(
  row: HTMLElement,
  orientation: Orientation,
  report: (hidden: ReadonlyMap<string, OverflowKind>) => void,
) {
  const vertical = orientation === 'vertical'
  const seen = new Map<string, { size: number; kind: OverflowKind }>()
  let more = 0
  const sizeOf = (el: HTMLElement) => (vertical ? el.offsetHeight : el.offsetWidth)
  const inFlow = (el: Element): el is HTMLElement => {
    if (!(el instanceof HTMLElement) || el.hidden || el.hasAttribute('data-leaving'))
      return false
    const { position, display } = getComputedStyle(el)
    return position !== 'absolute' && position !== 'fixed' && display !== 'none'
  }
  const measure = () => {
    const style = getComputedStyle(row)
    const gap = parseFloat(vertical ? style.rowGap : style.columnGap) || 0
    const room = vertical
      ? row.clientHeight -
        (parseFloat(style.paddingTop) || 0) -
        (parseFloat(style.paddingBottom) || 0)
      : row.clientWidth -
        (parseFloat(style.paddingLeft) || 0) -
        (parseFloat(style.paddingRight) || 0)
    const marks = [...row.querySelectorAll<HTMLElement>(':scope > [data-toolbar-item]')]
    const keys = marks.map((mark) => mark.dataset.toolbarItem!)
    marks.forEach((mark, at) => {
      const own: HTMLElement[] = []
      for (
        let el = mark.nextElementSibling;
        el && el !== marks[at + 1] && !el.hasAttribute('data-toolbar-more');
        el = el.nextElementSibling
      ) {
        if (inFlow(el)) own.push(el)
      }
      if (!own.length) return
      seen.set(keys[at]!, {
        size: own.reduce((sum, el) => sum + sizeOf(el), 0) + gap * (own.length - 1),
        kind: overflowKindOf(own),
      })
    })
    const moreButton = row.querySelector<HTMLElement>(':scope > [data-toolbar-more]')
    if (moreButton && inFlow(moreButton)) more = sizeOf(moreButton)
    const list = keys.map((key) => seen.get(key) ?? { size: 0, kind: 'keep' as const })
    // Before More has been drawn, it is taken as square, as tall as the row's tallest item.
    const moreSize =
      more ||
      Math.max(
        0,
        ...[...row.children]
          .filter(inFlow)
          .map((el) => (vertical ? el.offsetWidth : el.offsetHeight)),
      )
    const out = toolbarOverflowOf(list, room, gap, moreSize)
    report(new Map(keys.flatMap((key, at) => (out[at] ? [[key, list[at]!.kind]] : []))))
  }
  measure()
  if (typeof ResizeObserver === 'undefined') return () => {}
  const sizes = new ResizeObserver(measure)
  const watch = () => {
    sizes.disconnect()
    sizes.observe(row)
    for (const el of row.children) sizes.observe(el)
  }
  watch()
  // Items that come and go are watched too.
  const changes = new MutationObserver(watch)
  changes.observe(row, { childList: true })
  return () => {
    sizes.disconnect()
    changes.disconnect()
  }
}

/**
 * Whether an item can leave for the More menu: every control in it is one
 * that draws itself as a menu row (`data-menu-row`), such as a Toolbar button
 * or link, a Toggle or a Toggle group. One that holds a field, opens a popup
 * of its own (a menu's trigger: a menu can't hold it), is marked `data-keep`,
 * or holds a control with no row stays.
 */
function overflowKindOf(elements: readonly HTMLElement[]): OverflowKind {
  if (elements.length === 1 && elements[0]!.getAttribute('role') === 'separator')
    return 'separator'
  const stays = '[data-keep], input, textarea, select, [contenteditable], [aria-haspopup]'
  const acts = 'button, a[href]'
  const leaves = elements.every((el) => {
    if (el.matches(stays) || el.querySelector(stays)) return false
    const controls = [...(el.matches(acts) ? [el] : []), ...el.querySelectorAll(acts)]
    return (
      controls.length > 0 &&
      controls.every((control) => control.closest('[data-menu-row]'))
    )
  })
  return leaves ? 'item' : 'keep'
}

/**
 * Which items leave a row of `room` for its More menu, given each one's size
 * along the row and whether it can leave: none when all fit, and otherwise the
 * ones that can, from the end, until the rest and More fit. A separator goes
 * once nothing is left past it before the next one, or before it.
 */
function toolbarOverflowOf(
  items: readonly { size: number; kind: OverflowKind }[],
  room: number,
  gap: number,
  more: number,
): boolean[] {
  const hidden = items.map(() => false)
  // A row with no layout, such as one not drawn yet, keeps everything.
  if (room <= 0) return hidden
  const fits = (withMore: boolean) => {
    const sizes = items
      .filter((item, at) => !hidden[at] && item.size > 0)
      .map((item) => item.size)
    if (withMore) sizes.push(more)
    const total =
      sizes.reduce((sum, size) => sum + size, 0) + gap * Math.max(0, sizes.length - 1)
    // Half a pixel for sizes the browser rounds.
    return total <= room + 0.5
  }
  if (fits(false)) return hidden
  for (let at = items.length - 1; at >= 0 && !fits(true); at--) {
    if (items[at]!.kind !== 'item') continue
    hidden[at] = true
    items.forEach((item, line) => {
      if (item.kind !== 'separator') return
      const shown = (step: 1 | -1) => {
        for (let next = line + step; next >= 0 && next < items.length; next += step) {
          if (items[next]!.kind === 'separator') return false
          if (!hidden[next]) return true
        }
        return false
      }
      hidden[line] = !shown(1) || !shown(-1)
    })
  }
  return hidden
}

export {
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
  ToolbarInput,
  ToolbarLink,
  ToolbarSeparator,
  toolbarOverflowOf,
}
export type { OverflowKind }
