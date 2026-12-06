'use client'

import { buttonVariants } from '@/registry/components/kino/button'
import { fieldClearClassName } from '@/registry/components/kino/input'
import { labelClassName } from '@/registry/components/kino/label'
import { FieldShortcut, useFieldShortcut } from '@/registry/lib/field-shortcut'
import {
  createRowReveal,
  FilterListBody,
  FilterListChevron,
  FilterListClearIcon,
  FilterListData,
  FilterListInputGroup,
  type FilterListParts,
  FilterListRowContext,
  FilterListRows,
  filterListButtonClassName,
  filterListContentClassName,
  filterListGroupLabelClassName,
  filterListInputClassName,
  filterListItemClassName,
  filterListMatchClassName,
  filterListNoticeClassName,
  filterListPlacedRowClassName,
  placedRowStyle,
  filterListScrollerClassName,
  filterListSeparatorClassName,
  listItemCount,
  type RowReveal,
} from '@/registry/lib/filter-list'
import { RowLines, RowPicture } from '@/registry/lib/list-rows'
import { POPUP_COLLISION_PADDING, usePopupPresentation } from '@/registry/lib/popup'
import { mergeRefs } from '@/registry/lib/refs'
import { useEdgeFades } from '@/registry/lib/scroll'
import type { ListItem } from '@ui-sdk/core'
import {
  Autocomplete as AutocompletePrimitive,
  AutocompleteClear as AutocompleteClearPrimitive,
  AutocompleteContent as AutocompleteContentPrimitive,
  AutocompleteEmpty as AutocompleteEmptyPrimitive,
  AutocompleteGroup as AutocompleteGroupPrimitive,
  AutocompleteGroupLabel as AutocompleteGroupLabelPrimitive,
  AutocompleteInput as AutocompleteInputPrimitive,
  AutocompleteItem as AutocompleteItemPrimitive,
  AutocompleteItemIcon as AutocompleteItemIconPrimitive,
  AutocompleteItemText as AutocompleteItemTextPrimitive,
  AutocompleteLabel as AutocompleteLabelPrimitive,
  AutocompleteList as AutocompleteListPrimitive,
  type AutocompleteProps,
  AutocompleteSeparator as AutocompleteSeparatorPrimitive,
  AutocompleteStatus as AutocompleteStatusPrimitive,
  AutocompleteTrigger as AutocompleteTriggerPrimitive,
} from '@ui-sdk/react/autocomplete'
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react'

import { cn } from '@/lib/utils'

/*
 * ui-sdk's Autocomplete, whose value is the text itself, with the look the
 * lists with an input share (`registry/lib/filter-list`), as the Combobox
 * has it. The box grows out of the field, and as you type it moves to the
 * height of what still matches while one highlight glides between the rows.
 */

type AutocompleteContextValue = {
  /** Where the motion preference is read, for `presentation='auto'`. */
  setControl: (element: HTMLElement | null) => void
  /** The field's box, which the suggestions open under and are as wide as. */
  group: HTMLElement | null
  setGroup: (element: HTMLElement | null) => void
  /** Whether the field holds text, for the shortcut's keys. */
  filled: boolean
  /** The root's own `disabled`; a `<fieldset>` is read from the input. */
  disabled: boolean
  /** The highlight, for a long list that draws only the rows in view. */
  reveal: RowReveal
  /** How many `items` the autocomplete takes, before any filter. */
  count: number
}

const AutocompleteContext = createContext<AutocompleteContextValue | null>(null)

/**
 * The root. With `presentation='auto'`, a small touch screen opens the
 * suggestions as a sheet, unless motion is reduced (`popupPresentation`).
 */
function Autocomplete({ onValueChange, ...props }: AutocompleteProps) {
  const [shown, setControl] = usePopupPresentation(props.presentation ?? 'popover')
  const [group, setGroup] = useState<HTMLElement | null>(null)
  const [typed, setTyped] = useState(() => (props.defaultValue ?? '') !== '')
  const filled = props.value === undefined ? typed : props.value !== ''
  const disabled = props.disabled ?? false
  const [reveal] = useState(createRowReveal)
  const count = useMemo(
    () => (props.items ? listItemCount(props.items as ListItem<unknown>[]) : 0),
    [props.items],
  )
  const context = useMemo(
    () => ({ setControl, group, setGroup, filled, disabled, reveal, count }),
    [setControl, group, filled, disabled, reveal, count],
  )
  return (
    <AutocompleteContext value={context}>
      <AutocompletePrimitive
        {...props}
        presentation={shown}
        onHighlight={(value, details) => {
          props.onHighlight?.(value, details)
          reveal.highlight(details.index)
        }}
        onValueChange={(next, details) => {
          setTyped(next !== '')
          onValueChange?.(next, details)
        }}
      />
    </AutocompleteContext>
  )
}

function AutocompleteLabel({
  className,
  ...props
}: Omit<ComponentProps<typeof AutocompleteLabelPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <AutocompleteLabelPrimitive className={cn(labelClassName, className)} {...props} />
  )
}

/** The keys that focus the field, and whether its input has focus, from its group to its input. */
const ShortcutContext = createContext<{
  keys: string | undefined
  /** Whether the keys show: the field is empty, not focused and not disabled. */
  shown: boolean
  setFocused: (focused: boolean) => void
  /** An `AutocompleteClear` in the field shows the keys in its own place, so they trade places where they stand. */
  setCleared: (cleared: boolean) => void
}>({
  keys: undefined,
  shown: false,
  setFocused: () => {},
  setCleared: () => {},
})

/**
 * The field: the input and the buttons beside it, in the box every text
 * control has. The suggestions open under it. With `shortcut`, those keys
 * focus the field from anywhere on the page, and show at its end while it
 * is empty and not focused.
 */
function AutocompleteInputGroup({
  ref,
  shortcut,
  children,
  ...props
}: ComponentProps<typeof FilterListInputGroup> & {
  /** Keys as ui-sdk writes them, such as `'/'` or `'mod+k'`; not shown on a touch screen. */
  shortcut?: string
}) {
  const context = use(AutocompleteContext)
  const refs = useMemo(() => mergeRefs(ref, context?.setGroup), [ref, context])
  const [focused, setFocused] = useState(false)
  const [cleared, setCleared] = useState(false)
  const shown = !focused && !context?.filled && !context?.disabled
  const shortcutContext = useMemo(
    () => ({ keys: shortcut, shown, setFocused, setCleared }),
    [shortcut, shown],
  )
  return (
    <ShortcutContext value={shortcutContext}>
      <FilterListInputGroup ref={refs} data-autocomplete-input-group='' {...props}>
        {children}
        {shortcut && !cleared ? <FieldShortcut keys={shortcut} shown={shown} /> : null}
      </FilterListInputGroup>
    </ShortcutContext>
  )
}

/** The text you type, which is the value. */
function AutocompleteInput({
  className,
  ref,
  onFocus,
  onBlur,
  ...props
}: Omit<ComponentProps<typeof AutocompleteInputPrimitive>, 'className'> & {
  className?: string
}) {
  const context = use(AutocompleteContext)
  const shortcut = use(ShortcutContext)
  const [input, setInput] = useState<HTMLInputElement | null>(null)
  const ariaKeys = useFieldShortcut(
    shortcut.keys,
    input,
    (props.disabled ?? false) || (context?.disabled ?? false),
  )
  const setControl = context?.setControl
  const refs = useMemo(
    () => mergeRefs<HTMLInputElement>(ref, setControl, setInput, ariaKeys),
    [ref, setControl, ariaKeys],
  )
  return (
    <AutocompleteInputPrimitive
      ref={refs}
      className={cn(filterListInputClassName, className)}
      onFocus={(event) => {
        shortcut.setFocused(true)
        onFocus?.(event)
      }}
      onBlur={(event) => {
        shortcut.setFocused(false)
        onBlur?.(event)
      }}
      {...props}
    />
  )
}

/** Empties the field; it shows only while there is text. */
function AutocompleteClear({
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof AutocompleteClearPrimitive>, 'className'> & {
  className?: string
}) {
  const shortcut = use(ShortcutContext)
  const { setCleared } = shortcut
  useLayoutEffect(() => {
    setCleared(true)
    return () => setCleared(false)
  }, [setCleared])
  const clear = (
    <AutocompleteClearPrimitive
      data-field-clear=''
      aria-label='Clear'
      className={cn(
        buttonVariants({ variant: 'ghost', size: 'icon-xs' }),
        filterListButtonClassName,
        fieldClearClassName,
        className,
      )}
      {...props}
    >
      {children ?? <FilterListClearIcon />}
    </AutocompleteClearPrimitive>
  )
  if (!shortcut.keys) return clear
  // The shortcut's keys and the button share one place, so they trade places where they stand.
  return (
    <span className='grid justify-items-end *:col-start-1 *:row-start-1'>
      <FieldShortcut keys={shortcut.keys} shown={shortcut.shown} />
      {clear}
    </span>
  )
}

/** The chevron at the end of the field: opens the suggestions that match its text. */
function AutocompleteTrigger({
  className,
  ...props
}: Omit<ComponentProps<typeof AutocompleteTriggerPrimitive>, 'className' | 'children'> & {
  className?: string
}) {
  return (
    <AutocompleteTriggerPrimitive
      aria-label='Show suggestions'
      className={cn(
        buttonVariants({ variant: 'ghost', size: 'icon-xs' }),
        filterListButtonClassName,
        className,
      )}
      {...props}
    >
      <FilterListChevron />
    </AutocompleteTriggerPrimitive>
  )
}

/**
 * The box under the field. `className` goes on the box's content; every
 * other prop goes to ui-sdk's content.
 */
function AutocompleteContent({
  className,
  children,
  side = 'bottom',
  align = 'start',
  sideOffset = 6,
  anchor,
  ...props
}: Omit<ComponentProps<typeof AutocompleteContentPrimitive>, 'className' | 'children'> & {
  className?: string
  children?: ReactNode
}) {
  const group = use(AutocompleteContext)?.group
  return (
    <AutocompleteContentPrimitive
      data-filter-list-content=''
      side={side}
      align={align}
      sideOffset={sideOffset}
      collisionPadding={POPUP_COLLISION_PADDING}
      arrowPadding={0}
      anchor={anchor ?? group ?? undefined}
      className={filterListContentClassName}
      {...props}
    >
      {({ presentation }) => (
        <FilterListBody presentation={presentation} className={className}>
          {children}
        </FilterListBody>
      )}
    </AutocompleteContentPrimitive>
  )
}

/**
 * The suggestions, with the highlight that glides between them: rows and
 * groups of your own, a function of `{ items }`, the ones that still match,
 * or, without children, the autocomplete's `items`, each drawn by
 * `renderItem`. Drawn from `items`, a list of a hundred or more draws only
 * the rows in view.
 */
function AutocompleteList({
  className,
  children,
  renderItem = renderAutocompleteItem,
  ref,
  ...props
}: Omit<ComponentProps<typeof AutocompleteListPrimitive>, 'className'> & {
  className?: string
  /** How an item of the autocomplete's `items` is drawn, when the list has no children: an `AutocompleteItem`. */
  renderItem?: (item: ListItem<unknown>) => ReactNode
}) {
  const fades = useEdgeFades<HTMLDivElement>()
  const refs = useMemo(() => mergeRefs(ref, fades), [ref, fades])
  const root = use(AutocompleteContext)
  return (
    <AutocompleteListPrimitive
      ref={refs}
      className={filterListScrollerClassName}
      {...props}
    >
      {(state) => (
        <FilterListRows className={className}>
          {typeof children === 'function'
            ? children(state)
            : (children ?? (
                <FilterListData
                  items={state.items}
                  open={state.open}
                  virtual={root ?? undefined}
                  parts={autocompleteParts}
                  renderItem={renderItem}
                />
              ))}
        </FilterListRows>
      )}
    </AutocompleteListPrimitive>
  )
}

/** An item of the autocomplete's `items`, as a row with its label. */
function renderAutocompleteItem(item: ListItem<unknown>) {
  return (
    <AutocompleteItem
      value={String(item.value)}
      label={item.label}
      keywords={item.keywords}
      disabled={item.disabled}
    >
      <AutocompleteItemText>{item.label}</AutocompleteItemText>
    </AutocompleteItem>
  )
}

/**
 * A suggestion: the menus' row. Picking it puts its text in the field, or
 * its `label` where it holds more than text. With an `AutocompleteItemImage`
 * first, it is as tall as the photo.
 */
function AutocompleteItem({
  className,
  index,
  style,
  ref,
  ...props
}: Omit<ComponentProps<typeof AutocompleteItemPrimitive>, 'className'> & {
  className?: string
}) {
  // Drawn by a long list that draws only the rows in view: placed and measured there.
  const row = use(FilterListRowContext)
  const measure = row?.measure
  const refs = useMemo(() => mergeRefs(ref, measure), [ref, measure])
  return (
    <AutocompleteItemPrimitive
      data-menu-row=''
      ref={refs}
      index={row?.index ?? index}
      style={row ? placedRowStyle(style, row.start) : style}
      className={cn(
        filterListItemClassName,
        row && filterListPlacedRowClassName,
        className,
      )}
      {...props}
    />
  )
}

/** A suggestion's photo, before its text, such as a product's: 4:5, as tall as two lines. */
function AutocompleteItemImage(props: ComponentProps<typeof RowPicture>) {
  return <RowPicture {...props} />
}

/**
 * A suggestion's text with the part that matches what was typed in bold, so
 * the eye finds why it matched. Without children, its `label` or value.
 */
function AutocompleteItemText({
  className,
  description,
  ...props
}: Omit<ComponentProps<typeof AutocompleteItemTextPrimitive>, 'className'> & {
  className?: string
  /** A line under the text in muted, such as a product's category. */
  description?: ReactNode
}) {
  return (
    <RowLines description={description}>
      <AutocompleteItemTextPrimitive
        className={cn(filterListMatchClassName, className)}
        {...props}
      />
    </RowLines>
  )
}

/** A suggestion's icon, before its text. */
function AutocompleteItemIcon({
  className,
  ...props
}: Omit<ComponentProps<typeof AutocompleteItemIconPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <AutocompleteItemIconPrimitive
      className={cn(
        "flex shrink-0 items-center [&_svg:not([class*='text-'])]:text-muted-foreground",
        className,
      )}
      {...props}
    />
  )
}

function AutocompleteGroup(props: ComponentProps<typeof AutocompleteGroupPrimitive>) {
  return <AutocompleteGroupPrimitive {...props} />
}

function AutocompleteGroupLabel({
  className,
  ...props
}: Omit<ComponentProps<typeof AutocompleteGroupLabelPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <AutocompleteGroupLabelPrimitive
      className={cn(filterListGroupLabelClassName, className)}
      {...props}
    />
  )
}

function AutocompleteSeparator({
  className,
  ...props
}: Omit<ComponentProps<typeof AutocompleteSeparatorPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <AutocompleteSeparatorPrimitive
      className={cn(filterListSeparatorClassName, className)}
      {...props}
    />
  )
}

const autocompleteParts: FilterListParts = {
  Group: AutocompleteGroup,
  GroupLabel: AutocompleteGroupLabel,
  Separator: AutocompleteSeparator,
}

/** What shows when nothing matches, announced as it appears: say what was looked for. */
function AutocompleteEmpty({
  className,
  ...props
}: Omit<ComponentProps<typeof AutocompleteEmptyPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <AutocompleteEmptyPrimitive
      className={cn(filterListNoticeClassName, className)}
      {...props}
    />
  )
}

/** Announces a search that is running, or how many suggestions it found. */
function AutocompleteStatus({
  className,
  ...props
}: Omit<ComponentProps<typeof AutocompleteStatusPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <AutocompleteStatusPrimitive
      className={cn(filterListNoticeClassName, className)}
      {...props}
    />
  )
}

export {
  Autocomplete,
  AutocompleteClear,
  AutocompleteContent,
  AutocompleteEmpty,
  AutocompleteGroup,
  AutocompleteGroupLabel,
  AutocompleteInput,
  AutocompleteInputGroup,
  AutocompleteItem,
  AutocompleteItemIcon,
  AutocompleteItemImage,
  AutocompleteItemText,
  AutocompleteLabel,
  AutocompleteList,
  AutocompleteSeparator,
  AutocompleteStatus,
  AutocompleteTrigger,
}
