'use client'

import { Textarea } from '@/registry/components/kino/textarea'
import {
  FilterListBody,
  FilterListData,
  type FilterListParts,
  FilterListRows,
  filterListGroupLabelClassName,
  filterListItemClassName,
  filterListNoticeClassName,
  filterListScrollerClassName,
  filterListSeparatorClassName,
  type MatchMode,
  MatchText,
} from '@/registry/lib/filter-list'
import { POPUP_COLLISION_PADDING, popupPlacedClassName } from '@/registry/lib/popup'
import { mergeRefs } from '@/registry/lib/refs'
import { isComposing, type ListData, type ListItem } from '@ui-sdk/core'
import {
  createTriggerMenuController,
  TriggerMenu as TriggerMenuPrimitive,
  TriggerMenuContent as TriggerMenuContentPrimitive,
  type TriggerMenuContentState,
  type TriggerMenuController,
  TriggerMenuEmpty as TriggerMenuEmptyPrimitive,
  TriggerMenuGroup as TriggerMenuGroupPrimitive,
  TriggerMenuGroupLabel as TriggerMenuGroupLabelPrimitive,
  TriggerMenuHint as TriggerMenuHintPrimitive,
  TriggerMenuInput as TriggerMenuInputPrimitive,
  TriggerMenuItem as TriggerMenuItemPrimitive,
  TriggerMenuItemIcon as TriggerMenuItemIconPrimitive,
  TriggerMenuList as TriggerMenuListPrimitive,
  TriggerMenuSeparator as TriggerMenuSeparatorPrimitive,
  TriggerMenuStatus as TriggerMenuStatusPrimitive,
} from '@ui-sdk/react/trigger-menu'
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { cn } from '@/lib/utils'

/*
 * ui-sdk's Trigger menu: suggestions that open at a character typed in a
 * field, @ for people, / for commands, # for tags, and put the pick in place
 * of what was typed. It is the Combobox's box and rows,
 * grown out from under the character, while focus stays in the field. Inside
 * a Token input, it suggests into the token input, and a pick is a token.
 */

/** What the parts read of their root. */
const MenuContext = createContext<{
  /** The characters that open the menu, with how each one matches. */
  modes: ReadonlyMap<string, MatchMode | null>
  controller: TriggerMenuController | null
  autoHighlight: boolean
}>({ modes: new Map(), controller: null, autoHighlight: true })

/** What the menu lists, held as it was while it closes. */
const ContentContext = createContext<TriggerMenuContentState | null>(null)

/** What was typed after the trigger, and how its trigger matches, for the rows' marked text. */
const QueryContext = createContext<{ query: string; mode: MatchMode | null }>({
  query: '',
  mode: null,
})

/** The root: `triggers` are the characters that open it, and what each one lists. */
function TriggerMenu<T = string>({
  controller: controllerProp,
  autoHighlight = true,
  ...props
}: ComponentProps<typeof TriggerMenuPrimitive<T>>) {
  const { triggers } = props
  const [ownController] = useState(createTriggerMenuController)
  const controller = controllerProp ?? ownController
  const menu = useMemo(
    () => ({
      modes: new Map(triggers.map((each) => [each.char, matchModeOf(each.filter)])),
      controller,
      autoHighlight,
    }),
    [triggers, controller, autoHighlight],
  )
  return (
    <MenuContext value={menu}>
      <TriggerMenuPrimitive<T>
        controller={controller}
        autoHighlight={autoHighlight}
        {...props}
      />
    </MenuContext>
  )
}

/**
 * The marks a trigger's rows show, by how its `filter` matches: none for a
 * function or `false`, since only it knows what matched. Items a loader
 * brings are marked where they hold what was typed.
 */
function matchModeOf(filter: unknown): MatchMode | null {
  if (filter === undefined) return 'contains'
  return filter === 'contains' || filter === 'startsWith' || filter === 'fuzzy'
    ? filter
    : null
}

/**
 * The field to type in: Kino's Textarea, or a one-line field with
 * `render={<Input />}`. Leave it out inside a Token input.
 */
function TriggerMenuInput({
  render = <Textarea />,
  ...props
}: ComponentProps<typeof TriggerMenuInputPrimitive>) {
  return <TriggerMenuInputPrimitive render={render} {...props} />
}

/** What a letter's place in a field depends on, for the copy it is measured in. */
const COPIED_STYLES = [
  'direction',
  'font',
  'font-feature-settings',
  'letter-spacing',
  'line-height',
  'overflow-wrap',
  'padding',
  'tab-size',
  'text-align',
  'text-indent',
  'text-transform',
  'word-break',
  'word-spacing',
]

type Field = HTMLInputElement | HTMLTextAreaElement

/** Where the letter at `offset` is in a field, from the corner of its border box. */
function measureInCopy(field: Field, offset: number) {
  const { ownerDocument: page } = field
  const oneLine = field instanceof HTMLInputElement
  const style = getComputedStyle(field)
  const borderLeft = Number.parseFloat(style.borderLeftWidth) || 0
  const borders = borderLeft + (Number.parseFloat(style.borderRightWidth) || 0)
  const copy = page.createElement('div')
  for (const name of COPIED_STYLES)
    copy.style.setProperty(name, style.getPropertyValue(name))
  Object.assign(copy.style, {
    position: 'absolute',
    top: '0',
    left: '0',
    visibility: 'hidden',
    boxSizing: 'border-box',
    // Without a textarea's scrollbar, which its words wrap at. An input's own `clientWidth` leaves out its padding in Chrome.
    width: `${oneLine ? field.offsetWidth - borders : field.clientWidth}px`,
    whiteSpace: oneLine ? 'pre' : 'pre-wrap',
  })
  // A space of no width, so the end of the text has a place too.
  const text = page.createTextNode(`${field.value}\u200B`)
  copy.append(text)
  page.body.append(copy)
  const letter = page.createRange()
  letter.setStart(text, offset)
  letter.setEnd(text, offset + 1)
  const from = copy.getBoundingClientRect()
  const box = letter.getBoundingClientRect()
  copy.remove()
  return {
    x: (style.direction === 'rtl' ? box.right : box.left) - from.left + borderLeft,
    y: oneLine
      ? (field.offsetHeight - box.height) / 2
      : box.top - from.top + (Number.parseFloat(style.borderTopWidth) || 0),
    height: box.height,
  }
}

/**
 * Where the menu opens: at the trigger's own letter, or at an argument's
 * start. ui-sdk (0.1.0-beta.26) measures the place before that letter, which
 * is the end of the line above when the word wraps, and would put the menu
 * over the line being typed.
 */
function createLetterAnchor(controller: TriggerMenuController) {
  let last = { x: 0, y: 0, width: 0, height: 0 }
  let measured: { key: string; box: ReturnType<typeof measureInCopy> } | null = null

  const inField = (field: Field, start: number) => {
    const key = `${start},${field.offsetWidth},${field.clientWidth},${field.value}`
    if (measured?.key !== key) measured = { key, box: measureInCopy(field, start) }
    const { x, y, height } = measured.box
    const at = field.getBoundingClientRect()
    return {
      x: at.left + x - field.scrollLeft,
      y: at.top + y - field.scrollTop,
      width: 0,
      height,
    }
  }

  const inEditor = (node: Node, start: number) => {
    const letter = document.createRange()
    letter.setStart(node, start)
    if (node instanceof Text && start < node.length) letter.setEnd(node, start + 1)
    const box = letter.getBoundingClientRect()
    if (!box.height) return null
    const rtl = node.parentElement && getComputedStyle(node.parentElement).direction
    return {
      x: rtl === 'rtl' ? box.right : box.left,
      y: box.top,
      width: 0,
      height: box.height,
    }
  }

  const find = () => {
    const query = controller.getQuery()
    const word = `${controller.getMatch()?.trigger ?? ''}${query}`
    // An argument's start has no trigger before it.
    const startIn = (before: string) =>
      Math.max(0, before.length - (before.endsWith(word) ? word : query).length)
    const field = document.activeElement
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
      const caret = field.selectionStart
      return caret === null ? null : inField(field, startIn(field.value.slice(0, caret)))
    }
    const selection = getSelection()
    const node = selection?.focusNode
    if (!node || !field?.contains(node)) return null
    const caret = selection.focusOffset
    return inEditor(
      node,
      node instanceof Text ? startIn(node.data.slice(0, caret)) : caret,
    )
  }

  return {
    getBoundingClientRect: () => {
      if (controller.isOpen()) last = find() ?? last
      return last
    },
  }
}

/** The row Enter would pick. */
const LIT_ROW = '[role=option][data-highlighted]:not([hidden])'

/** Presses `key` in `field` again. False when something answered it. */
function pressAgain(field: Element, key: string) {
  return field.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
  )
}

/** What the browser does with Enter in a field, which it only does for a real key: a new line, or the form sent from a one-line field. */
function enterIn(field: Element) {
  if (field instanceof HTMLInputElement) field.form?.requestSubmit()
  else if (
    !document.execCommand('insertText', false, '\n') &&
    field instanceof HTMLTextAreaElement
  ) {
    field.setRangeText('\n', field.selectionStart, field.selectionEnd, 'end')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
}

/**
 * Enter and Tab where ui-sdk's own answer would be wrong. While a loader
 * looks, the rows are still the last search's, so a key that would pick the
 * first of them is held and picks the first of the new ones as they arrive,
 * unless something else is typed or pressed first; a row an arrow key went to
 * is picked at once. With no row to pick, Enter closes the menu and goes on
 * to the field, for its new line or its send, the held one included.
 *
 * ui-sdk (0.1.0-beta.26) hears keys on the document, in the capture phase, and
 * has no option for either case, so only the window hears them before it does.
 */
function useFieldKeys(
  content: RefObject<HTMLElement | null>,
  state: TriggerMenuContentState,
) {
  const loading = state.status === 'loading'
  const inArgument = state.argument != null
  const { controller, autoHighlight } = use(MenuContext)
  const held = useRef<{ key: string; field: Element; query?: string } | null>(null)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      held.current = null
      if (event.key !== 'Enter' && event.key !== 'Tab') return
      if (isComposing(event) || event.defaultPrevented) return
      if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
      const menu = content.current
      const field = event.target instanceof Element ? event.target : null
      // The field names the open menu it drives, and the row an arrow key went to.
      const driven = field?.getAttribute('aria-controls')
      if (!menu || !field || !driven) return
      if (menu.id !== driven && !menu.querySelector(`[id="${driven}"]`)) return
      if (field.hasAttribute('aria-activedescendant')) return
      const lit = menu.querySelector(LIT_ROW)
      // An argument takes what was typed, with no row to match it.
      if (!lit && inArgument) return
      if (loading && autoHighlight) {
        event.preventDefault()
        held.current = { key: event.key, field, query: controller?.getQuery() }
      } else if (!lit && event.key === 'Enter') controller?.close()
    }
    window.addEventListener('keydown', onKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [content, controller, autoHighlight, loading, inArgument])

  useEffect(() => {
    const press = held.current
    if (!press || loading) return
    held.current = null
    if (!state.open || controller?.getQuery() !== press.query) return
    if (document.activeElement !== press.field) return
    // The key again, so ui-sdk picks as it does for one pressed now, Tab's own way included.
    if (content.current?.querySelector(LIT_ROW)) pressAgain(press.field, press.key)
    else if (press.key === 'Enter') {
      controller?.close()
      if (pressAgain(press.field, press.key)) enterIn(press.field)
    }
  }, [content, controller, loading, state])
}

/** The box's content, which stays as it was picked from while the menu closes. */
function TriggerMenuBody({
  state,
  content,
  className,
  children,
}: {
  state: TriggerMenuContentState
  content: RefObject<HTMLElement | null>
  className?: string
  children: ReactNode
}) {
  const [last, setLast] = useState(state)
  if (state.open && state !== last) setLast(state)
  const shown = state.open ? state : last
  useFieldKeys(content, state)
  return (
    <ContentContext value={shown}>
      {/* One width while it is open, whatever the caret it opens at, so a row that leaves never jolts it narrower. */}
      <FilterListBody
        presentation='popover'
        className={cn('w-[min(24rem,var(--popup-available-width))] min-w-0', className)}
      >
        {children}
      </FilterListBody>
    </ContentContext>
  )
}

/**
 * The box: it grows out from under the trigger character and fades where it
 * is to close, at one width while it is open, so a row that leaves never jolts
 * it narrower; a long row wraps. `className` goes on the box's content;
 * every other prop goes to ui-sdk's content.
 */
function TriggerMenuContent({
  className,
  children,
  side = 'bottom',
  align = 'start',
  sideOffset = 6,
  ref,
  ...props
}: Omit<ComponentProps<typeof TriggerMenuContentPrimitive>, 'className' | 'children'> & {
  className?: string
  children?: ReactNode
}) {
  const content = useRef<HTMLDivElement>(null)
  const refs = useMemo(() => mergeRefs(content, ref), [ref])
  const { controller } = use(MenuContext)
  const [anchor] = useState(() => controller && createLetterAnchor(controller))
  return (
    <TriggerMenuContentPrimitive
      ref={refs}
      anchor={anchor}
      data-filter-list-content=''
      side={side}
      align={align}
      sideOffset={sideOffset}
      collisionPadding={POPUP_COLLISION_PADDING}
      arrowPadding={0}
      className={cn(popupPlacedClassName, 'flex flex-col text-sm')}
      {...props}
    >
      {(state) => (
        <TriggerMenuBody state={state} content={content} className={className}>
          {children}
        </TriggerMenuBody>
      )}
    </TriggerMenuContentPrimitive>
  )
}

/**
 * The suggestions: rows of
 * your own, a function of `{ trigger, query, items }` so each trigger lists
 * its own, or, without children, the trigger's `items`.
 */
function TriggerMenuList({
  className,
  children,
  ref,
  ...props
}: Omit<ComponentProps<typeof TriggerMenuListPrimitive>, 'className'> & {
  className?: string
}) {
  const { modes } = use(MenuContext)
  const held = use(ContentContext)
  return (
    <TriggerMenuListPrimitive
      ref={ref}
      className={cn(filterListScrollerClassName, 'not-has-[[role=option]]:hidden')}
      {...props}
    >
      {(live) => {
        const state = held ?? live
        return (
          <QueryContext
            value={{
              query: state.query,
              // An argument's suggestions match as ui-sdk's lists do by default.
              mode: state.argument
                ? 'contains'
                : state.trigger
                  ? (modes.get(state.trigger) ?? null)
                  : null,
            }}
          >
            <FilterListRows className={className}>
              {typeof children === 'function'
                ? children(state)
                : (children ?? (
                    <FilterListData
                      items={state.items as ListData<unknown>}
                      open={state.open}
                      parts={triggerMenuParts}
                      renderItem={renderTriggerMenuItem}
                    />
                  ))}
            </FilterListRows>
          </QueryContext>
        )
      }}
    </TriggerMenuListPrimitive>
  )
}

/** A trigger's item, as a row with its label. */
function renderTriggerMenuItem(item: ListItem<unknown>) {
  return (
    <TriggerMenuItem
      value={item.value}
      label={item.label}
      keywords={item.keywords}
      disabled={item.disabled}
    >
      <TriggerMenuItemText>{item.label}</TriggerMenuItemText>
    </TriggerMenuItem>
  )
}

/** A suggestion: the menus' row. Its `label` is what it is matched by and inserts. */
function TriggerMenuItem<T = string>({
  className,
  ...props
}: Omit<ComponentProps<typeof TriggerMenuItemPrimitive<T>>, 'className'> & {
  className?: string
}) {
  return (
    <TriggerMenuItemPrimitive<T>
      data-menu-row=''
      className={cn(filterListItemClassName, className)}
      {...props}
    />
  )
}

/**
 * A suggestion's text with the part that matches what was typed in bold, so
 * the eye finds why it matched. ui-sdk's other lists mark it themselves; the
 * Trigger menu's leaves it to its rows.
 */
function TriggerMenuItemText(
  props: Omit<ComponentProps<typeof MatchText>, 'query' | 'mode'>,
) {
  const { query, mode } = use(QueryContext)
  return <MatchText query={query} mode={mode} {...props} />
}

/** A suggestion's icon, before its text. */
function TriggerMenuItemIcon({
  className,
  ...props
}: Omit<ComponentProps<typeof TriggerMenuItemIconPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <TriggerMenuItemIconPrimitive
      className={cn(
        "flex shrink-0 items-center [&_svg:not([class*='text-'])]:text-muted-foreground",
        className,
      )}
      {...props}
    />
  )
}

function TriggerMenuGroup(props: ComponentProps<typeof TriggerMenuGroupPrimitive>) {
  return <TriggerMenuGroupPrimitive {...props} />
}

function TriggerMenuGroupLabel({
  className,
  ...props
}: Omit<ComponentProps<typeof TriggerMenuGroupLabelPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <TriggerMenuGroupLabelPrimitive
      className={cn(filterListGroupLabelClassName, className)}
      {...props}
    />
  )
}

function TriggerMenuSeparator({
  className,
  ...props
}: Omit<ComponentProps<typeof TriggerMenuSeparatorPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <TriggerMenuSeparatorPrimitive
      className={cn(filterListSeparatorClassName, className)}
      {...props}
    />
  )
}

const triggerMenuParts: FilterListParts = {
  Group: TriggerMenuGroup,
  GroupLabel: TriggerMenuGroupLabel,
  Separator: TriggerMenuSeparator,
}

/**
 * What shows when nothing matches, or while a loader looks with no rows to
 * show yet: say what was looked for.
 */
function TriggerMenuEmpty({
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof TriggerMenuEmptyPrimitive>, 'className'> & {
  className?: string
}) {
  const held = use(ContentContext)
  return (
    <TriggerMenuEmptyPrimitive
      className={cn(
        filterListNoticeClassName,
        'not-data-empty:not-data-loading:hidden [:has([role=option]:not([hidden]))>&]:hidden',
        className,
      )}
      {...props}
    >
      {typeof children === 'function'
        ? (state) => children(held ? { ...state, query: held.query } : state)
        : children}
    </TriggerMenuEmptyPrimitive>
  )
}

/**
 * What a screen reader hears once typing pauses: how many suggestions there
 * are, and the keys. It is heard, not seen, unless you give it a look.
 */
function TriggerMenuStatus({
  className,
  ...props
}: Omit<ComponentProps<typeof TriggerMenuStatusPrimitive>, 'className'> & {
  className?: string
}) {
  return <TriggerMenuStatusPrimitive className={cn('sr-only', className)} {...props} />
}

/** Ghost text at the caret for a command's arguments still to type, such as `<status>`. */
function TriggerMenuHint({
  className,
  ...props
}: Omit<ComponentProps<typeof TriggerMenuHintPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <TriggerMenuHintPrimitive
      className={cn('text-muted-foreground pointer-events-none', className)}
      {...props}
    />
  )
}

export {
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuEmpty,
  TriggerMenuGroup,
  TriggerMenuGroupLabel,
  TriggerMenuHint,
  TriggerMenuInput,
  TriggerMenuItem,
  TriggerMenuItemIcon,
  TriggerMenuItemText,
  TriggerMenuList,
  TriggerMenuSeparator,
  TriggerMenuStatus,
  matchModeOf,
}
