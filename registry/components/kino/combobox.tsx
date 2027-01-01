'use client'

import { buttonVariants } from '@/registry/components/kino/button'
import {
  fieldClearClassName,
  focusControl,
  InputInvalidIcon,
  inputBoxVariants,
  type InputBoxSize,
  type InputBoxVariant,
} from '@/registry/components/kino/input'
import { labelClassName } from '@/registry/components/kino/label'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import {
  ChipRemoveIcon,
  chipClassName,
  chipLeavingClassName,
  chipRemoveClassName,
} from '@/registry/lib/chip'
import { CutTooltip } from '@/registry/lib/cut'
import { useFieldProps } from '@/registry/lib/field-control'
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
  FilterListValue,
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
  filterListValueTriggerClassName,
  listItemCount,
  type RowReveal,
  MatchText,
  listSearch,
  type ListSearch,
} from '@/registry/lib/filter-list'
import { useFlow } from '@/registry/lib/flow'
import {
  listIndicatorClassName,
  menuIndicatorSlot,
  MenuTick,
  mutedMatchClassName,
  rowAsideClassName,
  RowLines,
  RowPicture,
  RowShortcut,
  RowWords,
} from '@/registry/lib/list-rows'
import { POPUP_COLLISION_PADDING, usePopupPresentation } from '@/registry/lib/popup'
import { markMounted, mergeRefs } from '@/registry/lib/refs'
import type { ListItem } from '@ui-sdk/core'
import {
  Combobox as ComboboxPrimitive,
  ComboboxChip as ComboboxChipPrimitive,
  ComboboxChipRemove as ComboboxChipRemovePrimitive,
  ComboboxChips as ComboboxChipsPrimitive,
  ComboboxClear as ComboboxClearPrimitive,
  ComboboxContent as ComboboxContentPrimitive,
  ComboboxCreate as ComboboxCreatePrimitive,
  ComboboxEmpty as ComboboxEmptyPrimitive,
  ComboboxGroup as ComboboxGroupPrimitive,
  ComboboxGroupLabel as ComboboxGroupLabelPrimitive,
  ComboboxInput as ComboboxInputPrimitive,
  ComboboxItem as ComboboxItemPrimitive,
  ComboboxItemIcon as ComboboxItemIconPrimitive,
  ComboboxItemIndicator as ComboboxItemIndicatorPrimitive,
  ComboboxItemText as ComboboxItemTextPrimitive,
  ComboboxLabel as ComboboxLabelPrimitive,
  ComboboxList as ComboboxListPrimitive,
  type ComboboxProps,
  ComboboxSeparator as ComboboxSeparatorPrimitive,
  ComboboxStatus as ComboboxStatusPrimitive,
  ComboboxTrigger as ComboboxTriggerPrimitive,
  ComboboxValue as ComboboxValuePrimitive,
  ComboboxValueIcon as ComboboxValueIconPrimitive,
} from '@ui-sdk/react/combobox'
import { Field as FieldPrimitive } from '@ui-sdk/react/field'
import { mergeProps, type PartProps, renderElement } from '@ui-sdk/react/primitive'
import {
  Children,
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { cn } from '@/lib/utils'

/*
 * ui-sdk's Combobox, with the look the lists with an input share
 * (`registry/lib/filter-list`). The box grows out of the field, and as you
 * type it moves to the height of what still matches, on `layout`. The rows
 * swap in place, and the row ui-sdk highlights lights where it is.
 */

type ComboboxContextValue = {
  /** Where the motion preference is read, for `presentation='auto'`. */
  setControl: (element: HTMLElement | null) => void
  /** A trigger with the value inside, when the input sits in the popup. */
  button: HTMLElement | null
  setButton: (element: HTMLElement | null) => void
  /** The field's box, which the list opens under and is as wide as. */
  group: HTMLElement | null
  setGroup: (element: HTMLElement | null) => void
  /** Where focus goes back to as a list with its search inside closes: its trigger, or what it opens from. */
  setReturnTo: (element: HTMLElement | null) => void
  /** The list's own popup. */
  setPopup: (element: HTMLElement | null) => void
  /** The input on the page; without one, the input is the list's search, in the popup. */
  setField: (element: HTMLInputElement | null) => void
  /** The highlight, for a long list that draws only the rows in view. */
  reveal: RowReveal
  /**
   * How many `items` the combobox takes, before any filter, or 0 while an
   * agent has it open: an agent picks from the rows on the page, so it gets them all.
   */
  count: number
  /** The root's `itemToValue`, which keys the rows. */
  itemToValue?: (value: unknown) => string
}

const ComboboxContext = createContext<ComboboxContextValue | null>(null)

/** What was typed and how it matches, for the words ui-sdk doesn't mark. */
const ComboboxSearchContext = createContext<ListSearch>({ query: '', mode: null })

/** The popup a part sits in, where an input is the list's search; null outside one. */
const PopupContext = createContext<{ open: boolean } | null>(null)
const openPopup = { open: true }
const closingPopup = { open: false }

/**
 * The root. The list opens on the picked row, and as you type, the first
 * match is highlighted, so Enter picks it; pass `autoHighlight={false}` to
 * leave the highlight to the arrow keys.
 * With `presentation='auto'`, a small touch screen opens the list as a
 * sheet, unless motion is reduced (`popupPresentation`). With the value in
 * its trigger (`ComboboxTrigger` with children), the input sits at the top
 * of the list: it opens empty with focus in it, and focus goes back to the
 * trigger when the list has closed.
 */
function Combobox<Value = string, Multiple extends boolean | undefined = false>(
  props: ComboboxProps<Value, Multiple>,
) {
  const [shown, setControl] = usePopupPresentation(props.presentation ?? 'popover')
  const [button, setButton] = useState<HTMLElement | null>(null)
  const [group, setGroup] = useState<HTMLElement | null>(null)
  const [field, setField] = useState<HTMLInputElement | null>(null)
  const returnTo = useRef<HTMLElement | null>(null)
  const [setReturnTo] = useState(() => (element: HTMLElement | null) => {
    returnTo.current = element
  })
  const popup = useRef<HTMLElement | null>(null)
  const [setPopup] = useState(() => (element: HTMLElement | null) => {
    popup.current = element
  })
  // Untouched until the text first changes, so ui-sdk starts it at the picked item's label.
  const [ownQuery, setOwnQuery] = useState(props.defaultQuery)
  // The field also holds the picked name, which is no search: only what was typed since the list opened is.
  const [typed, setTyped] = useState('')
  const query = props.multiple ? (props.query ?? ownQuery ?? '') : typed
  const filter = props.filter ?? 'contains'
  const searched = useMemo(() => listSearch(query, filter), [query, filter])
  const [reveal] = useState(createRowReveal)
  const [openedByAgent, setOpenedByAgent] = useState(false)
  const itemCount = useMemo(
    () => (props.items ? listItemCount(props.items as ListItem<unknown>[]) : 0),
    [props.items],
  )
  const count = openedByAgent ? 0 : itemCount
  const itemToValue = props.itemToValue as ((value: unknown) => string) | undefined
  const context = useMemo(
    () => ({
      setControl,
      button,
      setButton,
      group,
      setGroup,
      setReturnTo,
      setPopup,
      setField,
      reveal,
      count,
      itemToValue,
    }),
    [setControl, button, group, setReturnTo, setPopup, reveal, count, itemToValue],
  )
  return (
    <ComboboxContext value={context}>
      <ComboboxSearchContext value={searched}>
        <ComboboxPrimitive<Value, Multiple>
          // The picked row is highlighted, and in view, as the list opens, as a select's is.
          autoHighlight={props.multiple && !button ? true : 'selected'}
          {...props}
          presentation={shown}
          // Held here, so a search in the popup starts from nothing each time it opens.
          query={props.query ?? ownQuery}
          defaultQuery={undefined}
          onQueryChange={(next, details) => {
            setOwnQuery(next)
            // Closing puts the picked name back, while the rows leave as they were. An agent's search is `imperative`.
            if (details.reason === 'input-change' || details.reason === 'imperative')
              setTyped(next)
            if (details.reason === 'clear-press') setTyped('')
            props.onQueryChange?.(next, details)
          }}
          onHighlight={(value, details) => {
            props.onHighlight?.(value, details)
            reveal.highlight(details.index)
          }}
          onOpenChange={(open, details) => {
            props.onOpenChange?.(open, details)
            if (details.canceled) return
            if (open) {
              setOpenedByAgent(details.source === 'agent')
              if (details.reason !== 'input-change') setTyped('')
              // ui-sdk hands focus back, as it closes, to what had it as it
              // opened: the button it opens from, even when a press opened it.
              button?.focus({ preventScroll: true })
              if (!field) setOwnQuery('')
              // A press on a field that shows the picked name selects it, so
              // what the person types takes its place.
              else if (
                details.reason === 'trigger-press' &&
                field === document.activeElement &&
                field.selectionStart === field.selectionEnd
              )
                field.select()
              return
            }
            if (field) return
            // Back where it opened from as it closes, unless focus went on
            // somewhere else, such as where the callback sent it. Once the
            // pick has rendered, so the button reads the new value as focus lands.
            queueMicrotask(() => {
              const left = document.activeElement
              if (left === document.body || popup.current?.contains(left))
                returnTo.current?.focus({ preventScroll: true })
            })
          }}
        />
      </ComboboxSearchContext>
    </ComboboxContext>
  )
}

function ComboboxLabel({
  className,
  ...props
}: Omit<ComponentProps<typeof ComboboxLabelPrimitive>, 'className'> & {
  className?: string
}) {
  return <ComboboxLabelPrimitive className={cn(labelClassName, className)} {...props} />
}

/**
 * The field: the input and the buttons beside it, in the box every text
 * control has. The list opens under it and is as wide as it.
 */
function ComboboxInputGroup({
  ref,
  ...props
}: ComponentProps<typeof FilterListInputGroup>) {
  const context = use(ComboboxContext)
  const refs = useMemo(() => mergeRefs(ref, context?.setGroup), [ref, context])
  return <FilterListInputGroup ref={refs} data-combobox-input-group='' {...props} />
}

/**
 * The text you type. In a field or among chips it fills the room left; in
 * the list's box, with the value in the trigger, it is the box's search line,
 * named by its `aria-label`, since the trigger is the Field's control then.
 */
function ComboboxInput({
  className,
  ref,
  ...props
}: Omit<ComponentProps<typeof ComboboxInputPrimitive>, 'className'> & {
  className?: string
}) {
  const context = use(ComboboxContext)
  const popup = use(PopupContext)
  const search = useRef<HTMLInputElement>(null)
  const inPopup = popup !== null
  const setField = context?.setField
  const setControl = context?.setControl
  const refs = useMemo(
    () => mergeRefs(ref, setControl, inPopup ? search : setField),
    [ref, setControl, setField, inPopup],
  )
  // In the popup, it takes focus as the popup opens, so what you type after a press lands in it.
  const searching = popup?.open
  useLayoutEffect(() => {
    if (searching) search.current?.focus({ preventScroll: true })
  }, [searching])
  const input = (
    <ComboboxInputPrimitive
      ref={refs}
      className={cn(
        filterListInputClassName,
        // Among chips: a chip's height, beside the last chip, and never
        // narrower than a short word; a longer placeholder ends in an ellipsis.
        'in-data-[slot=combobox-chips]:h-(--control-height-xs) in-data-[slot=combobox-chips]:min-w-28 in-data-[slot=combobox-chips]:text-ellipsis in-data-[slot=combobox-chips]:px-1.5',
        // Among chips it glides on `layout` to where a chip that came or went
        // leaves it (`followFlow`), from where it was seen.
        'in-data-[slot=combobox-chips]:[transition:translate_var(--motion-layout-duration)_var(--motion-layout-easing)] data-[flow=start]:transition-none motion-reduce:transition-none',
        className,
      )}
      {...props}
    />
  )
  // In the popup it is the list's search, a field of its own: the Field
  // around the combobox names its trigger.
  return inPopup ? <FieldPrimitive className='contents'>{input}</FieldPrimitive> : input
}

/** Empties the value; it shows only while there is one. */
function ComboboxClear({
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof ComboboxClearPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <ComboboxClearPrimitive
      data-variant='faint'
      data-field-clear=''
      aria-label='Clear'
      className={cn(
        buttonVariants({ variant: 'faint', size: 'icon-xs' }),
        filterListButtonClassName,
        fieldClearClassName,
        className,
      )}
      {...props}
    >
      {children ?? <FilterListClearIcon />}
    </ComboboxClearPrimitive>
  )
}

/**
 * Opens the list. In a field it is the chevron at its end. On its own, with
 * the value inside (`ComboboxValue`), the list's search sits at the list's
 * top: it looks like a select and is the Field's control, or, with
 * `render`, it is that element with its children, such as a button inside
 * another control's box.
 */
function ComboboxTrigger({
  className,
  children,
  ref,
  render,
  size,
  ...props
}: Omit<ComponentProps<typeof ComboboxTriggerPrimitive>, 'className' | 'children'> & {
  className?: string
  children?: ReactNode
  /** With the value inside, its height and text, as a Select trigger's. */
  size?: InputBoxSize
}) {
  const context = use(ComboboxContext)
  const withValue = children !== undefined
  const refs = useMemo(
    () => mergeRefs(ref, context?.setControl, withValue ? context?.setButton : undefined),
    [ref, context, withValue],
  )
  if (!withValue) {
    return (
      <ComboboxTriggerPrimitive
        data-variant='faint'
        ref={refs}
        aria-label='Show options'
        className={cn(
          buttonVariants({ variant: 'faint', size: 'icon-xs' }),
          filterListButtonClassName,
          className,
        )}
        render={render}
        {...props}
      >
        <FilterListChevron />
      </ComboboxTriggerPrimitive>
    )
  }
  if (render) {
    return (
      <ComboboxTriggerPrimitive
        ref={refs}
        className={className}
        render={render}
        {...props}
      >
        {children}
      </ComboboxTriggerPrimitive>
    )
  }
  return (
    <ComboboxValueTrigger ref={refs} size={size} className={className} {...props}>
      {children}
    </ComboboxValueTrigger>
  )
}

/** A trigger with the value in it, as a select's: the Field's control, so its label names it and a press on the label opens it. */
function ComboboxValueTrigger({
  className,
  children,
  size,
  ...props
}: Omit<ComponentProps<typeof ComboboxTriggerPrimitive>, 'className' | 'children'> & {
  className?: string
  children?: ReactNode
  size?: InputBoxSize
}) {
  const valueId = useId()
  const nameId = useId()
  const { props: own } = useFieldProps(props)
  const { 'aria-label': name, 'aria-labelledby': labelledBy, ...rest } = own
  // An `aria-label` with no label to point at names it through a node of its own.
  const label = labelledBy ?? (name ? nameId : undefined)
  return (
    <CutTooltip
      render={
        <ComboboxTriggerPrimitive
          className={cn(filterListValueTriggerClassName(size), className)}
          {...rest}
          // Named by its label and the value it shows, as a select is, so the words on it are in its name.
          aria-labelledby={label ? `${label} ${valueId}` : undefined}
        >
          {name && !labelledBy ? (
            <span id={nameId} hidden>
              {name}
            </span>
          ) : null}
          <FilterListValue id={valueId}>{children}</FilterListValue>
        </ComboboxTriggerPrimitive>
      }
    />
  )
}

/**
 * The picked value, as a function of `{ value, label, labels }`, or the
 * labels joined. Inside a trigger, the placeholder shows while nothing is
 * picked: `{(state) => state.label || 'Pick a country'}`.
 */
const ComboboxValue = ComboboxValuePrimitive

/** The picked row's icon, beside the value in a trigger. */
function ComboboxValueIcon(props: ComponentProps<typeof ComboboxValueIconPrimitive>) {
  return <ComboboxValueIconPrimitive {...props} />
}

/** What moves among the chips: the chips and the input after them. */
const flowItems = '[data-slot=combobox-chip], [data-slot=combobox-input]'

/**
 * The picked values, as chips, with the input after the last one: the field
 * of a combobox that takes many. Render each value as a `ComboboxChip` in a
 * `ComboboxValue`. A chip that comes or goes moves the others to their new
 * places, across lines too, and the field grows or shrinks a line at a time,
 * on `layout`; a chip that goes fades where it was. `inset`, it has no box of
 * its own and takes the size of the one around it.
 */
function ComboboxChips({
  className,
  children,
  variant = 'box',
  size,
  ref,
  ...props
}: Omit<ComponentProps<typeof ComboboxChipsPrimitive>, 'className' | 'children'> & {
  className?: string
  children?: ReactNode
  variant?: InputBoxVariant
  size?: InputBoxSize
}) {
  const refs = useMemo(() => mergeRefs(markMounted, ref), [ref])
  return (
    <ComboboxChipsPrimitive
      ref={refs}
      onPointerDown={focusControl}
      className={cn(
        inputBoxVariants({ variant, size: variant === 'inset' ? null : size }),
        'group/chips cursor-text',
        // It wraps, so its corner is capped.
        variant === 'box' &&
          'min-h-[calc(var(--field-height)+2px)] rounded-(--control-radius-capped)',
        className,
      )}
      {...props}
    >
      <ChipsFlow variant={variant}>{children}</ChipsFlow>
      <InputInvalidIcon className={cn(variant === 'box' && 'pe-1')} />
    </ComboboxChipsPrimitive>
  )
}

/*
 * The frame moves to the row's height as it wraps, and the row's chips flow.
 * A component of its own, so the effect has its elements on the first render.
 */
function ChipsFlow({
  variant,
  children,
}: {
  variant: InputBoxVariant
  children: ReactNode
}) {
  const { frame, row } = useFlow<HTMLDivElement, HTMLDivElement>(flowItems)
  return (
    <div
      ref={frame}
      className='min-w-0 flex-1 self-stretch overflow-clip transition-[height] duration-(--motion-layout-duration) ease-(--motion-layout-easing) motion-reduce:transition-none'
    >
      <div
        ref={row}
        data-combobox-chips-row=''
        // A chip sits the same distance from every edge of the box as from
        // the next chip, at every density.
        className={cn(
          'relative isolate flex min-h-(--field-height) flex-wrap items-center gap-1 p-[calc((var(--field-height)-var(--control-height-xs))/2)]',
          // With no box to sit inside, the first chip, or the text before
          // there is one, starts where an `inset` Input's text does.
          variant === 'inset' &&
            'px-(--control-padding) [&>[data-slot=combobox-input]:first-child]:ps-0',
        )}
      >
        {children}
      </div>
    </div>
  )
}

/**
 * A picked value, with its remove button, "Remove" and its label. Arrow keys
 * reach it from the input; Backspace or Delete removes it. It scales in when
 * picked. Without children, it shows the value's label.
 */
function ComboboxChip<Value = string>({
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof ComboboxChipPrimitive<Value>>, 'className' | 'children'> & {
  className?: string
  children?: ReactNode
}) {
  return (
    <CutTooltip
      render={
        <ComboboxChipPrimitive<Value>
          className={cn(
            chipClassName,
            // Above the input, whose caret and placeholder glide behind the chips.
            'z-1 ps-2 data-disabled:pe-2 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-hidden forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-solid',
            // It scales in on `enter` once the field has painted, glides to a new
            // place on `layout` (`followFlow`), and its copy fades and shrinks
            // where it was on `exit`. A chip pointed out (`data-flash`), such as
            // one typed again, inverts for a moment on `press`.
            '[transition:opacity_var(--motion-enter-duration)_var(--motion-enter-easing),scale_var(--motion-enter-duration)_var(--motion-enter-easing),translate_var(--motion-layout-duration)_var(--motion-layout-easing),color_var(--motion-press-duration)_var(--motion-press-fade-easing),background-color_var(--motion-press-duration)_var(--motion-press-fade-easing),box-shadow_var(--motion-press-duration)_var(--motion-press-fade-easing)] group-data-mounted/chips:starting:opacity-0 motion-safe:group-data-mounted/chips:starting:scale-95',
            'data-[flow=start]:[transition:opacity_var(--motion-enter-duration)_var(--motion-enter-easing),scale_var(--motion-enter-duration)_var(--motion-enter-easing),color_var(--motion-press-duration)_var(--motion-press-fade-easing),background-color_var(--motion-press-duration)_var(--motion-press-fade-easing),box-shadow_var(--motion-press-duration)_var(--motion-press-fade-easing)] motion-reduce:[transition:opacity_var(--motion-enter-duration)_var(--motion-enter-easing),color_var(--motion-press-duration)_var(--motion-press-fade-easing),background-color_var(--motion-press-duration)_var(--motion-press-fade-easing),box-shadow_var(--motion-press-duration)_var(--motion-press-fade-easing)]',
            chipLeavingClassName,
            'data-flash:bg-foreground data-flash:text-background forced-colors:data-flash:outline-2 forced-colors:data-flash:outline-offset-1',
            className,
          )}
          {...props}
        >
          {(state) => (
            <>
              <span data-cut dir='auto' className='min-w-0 truncate'>
                {children ?? state.label}
              </span>
              <ComboboxChipRemovePrimitive
                aria-label={`Remove ${state.label}`}
                className={cn(
                  chipRemoveClassName,
                  'in-data-flash:text-background data-disabled:hidden',
                )}
              >
                <ChipRemoveIcon />
              </ComboboxChipRemovePrimitive>
            </>
          )}
        </ComboboxChipPrimitive>
      }
    />
  )
}

/**
 * The rows: rows and groups of
 * your own, a function of `{ items }`, the items that still match, or,
 * without children, the combobox's `items`, each drawn by `renderItem`. Drawn
 * from `items`, a list of a hundred or more draws only the rows in view. It
 * scrolls once it is taller than the box allows.
 */
function ComboboxList({
  className,
  children,
  renderItem = renderComboboxItem,
  ref,
  ...props
}: Omit<ComponentProps<typeof ComboboxListPrimitive>, 'className'> & {
  className?: string
  /** How an item of the combobox's `items` is drawn, when the list has no children: a `ComboboxItem`. */
  renderItem?: (item: ListItem<unknown>) => ReactNode
}) {
  const root = use(ComboboxContext)
  return (
    <ComboboxListPrimitive ref={ref} className={filterListScrollerClassName} {...props}>
      {(state) => (
        <FilterListRows className={className}>
          {typeof children === 'function'
            ? children(state)
            : (children ?? (
                <FilterListData
                  items={state.items}
                  open={state.open}
                  virtual={root ?? undefined}
                  toKey={root?.itemToValue}
                  parts={comboboxParts}
                  renderItem={renderItem}
                />
              ))}
        </FilterListRows>
      )}
    </ComboboxListPrimitive>
  )
}

/** An item of the combobox's `items`, as a row with its label. */
function renderComboboxItem(item: ListItem<unknown>) {
  return (
    <ComboboxItem
      value={item.value}
      label={item.label}
      keywords={item.keywords}
      disabled={item.disabled}
    >
      <ComboboxItemText>{item.label}</ComboboxItemText>
    </ComboboxItem>
  )
}

/**
 * A row: the menus' own, with the tick at its end, as on the Select. Its text is
 * what the input shows once picked, or `label` where it holds more than
 * text; put it in a `ComboboxItemText` to mark what matched.
 */
function ComboboxItem<Value = string>({
  className,
  children,
  indicator = true,
  index,
  style,
  ref,
  ...props
}: Omit<ComponentProps<typeof ComboboxItemPrimitive<Value>>, 'className' | 'children'> & {
  className?: string
  children?: ReactNode
  /** Whether the row keeps room for the tick of a picked value. Off for a list that never shows one. */
  indicator?: boolean
}) {
  // Drawn by a long list that draws only the rows in view: placed and measured there.
  const row = use(FilterListRowContext)
  const measure = row?.measure
  const refs = useMemo(() => mergeRefs(ref, measure), [ref, measure])
  return (
    <ComboboxItemPrimitive<Value>
      data-menu-row=''
      ref={refs}
      index={row?.index ?? index}
      style={row ? placedRowStyle(style, row.start) : style}
      className={cn(
        filterListItemClassName,
        // A row whose aside can wrap holds its items to the top, on its first
        // line, with the padding that keeps a one-line row as tall as the others.
        'has-[[data-row-aside]]:items-start has-[[data-row-aside]]:py-[max(0px,calc((var(--control-height-sm)-1lh)/2))] has-[[data-row-aside]]:[contain-intrinsic-size:auto_1lh]',
        row && filterListPlacedRowClassName,
        className,
      )}
      {...props}
    >
      {children}
      {indicator ? (
        <span data-menu-indicator='' className={menuIndicatorSlot}>
          <ComboboxItemIndicatorPrimitive keepMounted className={listIndicatorClassName}>
            <MenuTick />
          </ComboboxItemIndicatorPrimitive>
        </span>
      ) : null}
    </ComboboxItemPrimitive>
  )
}

/**
 * A row's text, with the part that matched what was typed in bold. With an
 * `aside` or a `ComboboxItemEnd`, give the item the `label` the input shows
 * once it is picked.
 */
function ComboboxItemText({
  className,
  description,
  aside,
  ...props
}: Omit<ComponentProps<typeof ComboboxItemTextPrimitive>, 'className'> & {
  className?: string
  /** A line under the text in muted, such as a person's email. */
  description?: ReactNode
  /**
   * Muted words after the text on its line, such as a country, marked where
   * they match what was typed. They count for the filter only in the item's `keywords`.
   */
  aside?: string
}) {
  return (
    <RowLines description={description}>
      <RowWords
        aside={
          aside === undefined ? undefined : (
            <MarkedWords
              data-row-aside=''
              className={cn(rowAsideClassName, mutedMatchClassName)}
            >
              {aside}
            </MarkedWords>
          )
        }
      >
        <ComboboxItemTextPrimitive
          className={cn(filterListMatchClassName, className)}
          {...props}
        />
      </RowWords>
    </RowLines>
  )
}

/** `children` with what was typed marked in the words among them, for a row's words beside its text: ui-sdk keys that by the row, so a row holds one. */
function MarkedWords({
  children,
  ...props
}: Omit<ComponentProps<typeof MatchText>, 'children' | 'query' | 'mode' | 'ranges'> & {
  children: ReactNode
}) {
  const { query, mode } = use(ComboboxSearchContext)
  return Children.map(children, (child) =>
    typeof child === 'string' && child.trim() !== '' ? (
      <MatchText query={query} mode={mode} {...props}>
        {child}
      </MatchText>
    ) : (
      child
    ),
  )
}

/**
 * Text at a row's end, such as an offset, a code or a count: muted, marked
 * where it matches what was typed, and left to right in a right-to-left list
 * too. It sits on the row's first line beside a description or an aside.
 */
function ComboboxItemEnd({
  className,
  children,
  ...props
}: ComponentProps<typeof RowShortcut>) {
  return (
    <>
      {/* Joins the row's words in its name, as "London United Kingdom GMT+1 14:30". */}{' '}
      <RowShortcut
        data-row-end=''
        className={cn(
          // One line of the row's text tall, so it lines up with the first.
          'leading-5 group-has-[[data-row-lines],[data-row-aside]]/menu-row:self-start',
          className,
        )}
        {...props}
      >
        <MarkedWords className={mutedMatchClassName}>{children}</MarkedWords>
      </RowShortcut>
    </>
  )
}

/** The part of a row's end that reads first, in the row's own colour and size, such as the time in a zone. */
function ComboboxItemEndValue({
  className,
  children,
  render,
  ...props
}: Omit<PartProps<'span'>, 'className' | 'children'> & {
  className?: string
  children?: ReactNode
}) {
  return renderElement(
    'span',
    mergeProps(
      {
        className: cn(
          // A gap of its own, beside the space that joins the words in the row's name.
          'text-foreground in-data-highlighted:text-foreground ms-2 text-sm leading-none forced-colors:in-data-highlighted:text-[HighlightText]',
          className,
        ),
        children: <MarkedWords>{children}</MarkedWords>,
      },
      props,
    ),
    render,
  )
}

/** A row's photo, before its text, such as a product's: 4:5, as tall as two lines. */
function ComboboxItemImage(props: ComponentProps<typeof RowPicture>) {
  return <RowPicture {...props} />
}

/** A row's icon, before its text. */
function ComboboxItemIcon({
  className,
  ...props
}: Omit<ComponentProps<typeof ComboboxItemIconPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <ComboboxItemIconPrimitive
      className={cn(
        "flex shrink-0 items-center [&_svg:not([class*='text-'])]:text-muted-foreground",
        className,
      )}
      {...props}
    />
  )
}

/**
 * The row that adds what was typed, while no row's label matches it
 * exactly: "Create" and the text, or your own words. `onCreate` saves it;
 * picking it doesn't change the value by itself.
 */
function ComboboxCreate({
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof ComboboxCreatePrimitive>, 'className' | 'children'> & {
  className?: string
  children?: ReactNode | ((state: { query: string; pending: boolean }) => ReactNode)
}) {
  return (
    <ComboboxCreatePrimitive
      data-menu-row=''
      className={cn(
        filterListItemClassName,
        'data-pending:text-muted-foreground',
        className,
      )}
      {...props}
    >
      {(state) => (
        <>
          <CreateRowIcon />
          <span className='min-w-0'>
            {typeof children === 'function'
              ? children(state)
              : (children ?? `Create “${state.query}”`)}
          </span>
        </>
      )}
    </ComboboxCreatePrimitive>
  )
}

function CreateRowIcon() {
  return (
    <IconPlaceholder
      lucide='PlusIcon'
      tabler='IconPlus'
      hugeicons='PlusSignIcon'
      phosphor='PlusIcon'
      remixicon='RiAddLine'
      aria-hidden
    />
  )
}

function ComboboxGroup(props: ComponentProps<typeof ComboboxGroupPrimitive>) {
  return <ComboboxGroupPrimitive {...props} />
}

function ComboboxGroupLabel({
  className,
  ...props
}: Omit<ComponentProps<typeof ComboboxGroupLabelPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <ComboboxGroupLabelPrimitive
      className={cn(filterListGroupLabelClassName, className)}
      {...props}
    />
  )
}

function ComboboxSeparator({
  className,
  ...props
}: Omit<ComponentProps<typeof ComboboxSeparatorPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <ComboboxSeparatorPrimitive
      className={cn(filterListSeparatorClassName, className)}
      {...props}
    />
  )
}

const comboboxParts: FilterListParts = {
  Group: ComboboxGroup,
  GroupLabel: ComboboxGroupLabel,
  Separator: ComboboxSeparator,
}

/** What shows when nothing matches, announced as it appears: say what was looked for. */
function ComboboxEmpty({
  className,
  ...props
}: Omit<ComponentProps<typeof ComboboxEmptyPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <ComboboxEmptyPrimitive
      className={cn(filterListNoticeClassName, className)}
      {...props}
    />
  )
}

/** Announces a search that is running, or how many results it found. */
function ComboboxStatus({
  className,
  ...props
}: Omit<ComponentProps<typeof ComboboxStatusPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <ComboboxStatusPrimitive
      className={cn(filterListNoticeClassName, className)}
      {...props}
    />
  )
}

/**
 * The box, under the field, the chips or the trigger. `className` goes on
 * the box's content; every other prop goes to ui-sdk's content.
 */
function ComboboxContent({
  ref,
  className,
  children,
  side = 'bottom',
  align = 'start',
  sideOffset = 6,
  anchor,
  ...props
}: Omit<ComponentProps<typeof ComboboxContentPrimitive>, 'className' | 'children'> & {
  className?: string
  children?: ReactNode
}) {
  const context = use(ComboboxContext)
  const opener = anchor ?? context?.group ?? context?.button ?? null
  const setPopup = context?.setPopup
  const refs = useMemo(() => mergeRefs(ref, setPopup), [ref, setPopup])
  useEffect(() => {
    context?.setReturnTo(
      context.button ?? (anchor instanceof HTMLElement ? anchor : null),
    )
  })
  return (
    <ComboboxContentPrimitive
      ref={refs}
      data-filter-list-content=''
      side={side}
      align={align}
      sideOffset={sideOffset}
      collisionPadding={POPUP_COLLISION_PADDING}
      arrowPadding={0}
      anchor={opener ?? undefined}
      className={filterListContentClassName}
      {...props}
    >
      {({ presentation, open }) => (
        <FilterListBody presentation={presentation} className={className}>
          <PopupContext value={open ? openPopup : closingPopup}>{children}</PopupContext>
        </FilterListBody>
      )}
    </ComboboxContentPrimitive>
  )
}

export {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxClear,
  ComboboxContent,
  ComboboxCreate,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxGroupLabel,
  ComboboxInput,
  ComboboxInputGroup,
  ComboboxItem,
  ComboboxItemEnd,
  ComboboxItemEndValue,
  ComboboxItemIcon,
  ComboboxItemImage,
  ComboboxItemText,
  ComboboxLabel,
  ComboboxList,
  ComboboxSeparator,
  ComboboxStatus,
  ComboboxTrigger,
  ComboboxValue,
  ComboboxValueIcon,
}
