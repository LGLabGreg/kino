'use client'

import { Field, FieldError, FieldLabel } from '@/registry/components/kino/field'
import {
  focusControl,
  type InputBoxSize,
  InputInvalidIcon,
  inputBoxVariants,
} from '@/registry/components/kino/input'
import {
  InputGroupAddon,
  InputGroupButton,
  inputGroupPresence,
} from '@/registry/components/kino/input-group'
import { useSpinner } from '@/registry/components/kino/spinner'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import { announce } from '@/registry/lib/announce'
import { useControllable } from '@/registry/lib/controllable'
import { editInPlace, type EditInPlaceReason } from '@/registry/lib/edit-in-place'
import { useFieldProps } from '@/registry/lib/field-control'
import { noticeIcon } from '@/registry/lib/notice'
import { mergeRefs } from '@/registry/lib/refs'
import { isBlank, sameValue } from '@/registry/lib/same-value'
import { settle } from '@/registry/lib/settle'
import { Swap, SwapText } from '@/registry/lib/swap'
import type { ChangeDetails } from '@ui-sdk/core'
import { type PartProps, usePart, usePrimitive } from '@ui-sdk/react/primitive'
import { cva } from 'class-variance-authority'
import {
  type MouseEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { cn } from '@/lib/utils'

/**
 * How the edit reads and saves. `quiet`: plain text at rest, and a save that
 * shows at once, with a mark after the text. `actions`: a pencil under the pointer,
 * Save and Cancel in the field, which stays open until the save is done.
 */
type InlineEditVariant = 'quiet' | 'actions'

/**
 * Where a save is: none running, running, just saved (Quiet's tick), failed
 * (Quiet's old text back), or done and waiting for Save's spinner to have
 * shown long enough (Actions).
 */
type InlineEditStatus = 'idle' | 'saving' | 'saved' | 'failed' | 'closing'

/** What a commit does with the draft. */
type InlineEditOutcome<T> =
  | { kind: 'unchanged' }
  | { kind: 'invalid'; message: string }
  | { kind: 'save'; value: T }

/** How tall the box and its control stand: a control's `default`, or `lg` for a key fact. */
type InlineEditSize = Extract<InputBoxSize, 'default' | 'lg'>

/** A value held apart from the value, which may be `null` itself: a save running, or one that failed. */
type Held<T> = { value: T }

/** How a control's popup closing ends the edit: put back, saved, or not at all. */
type InlineEditEnd = { kind: 'save'; reason: EditInPlaceReason } | { kind: 'none' }

/**
 * What the control passed in gets: the draft and its change callback, the
 * callback a control with a popup closes it through, and the size to take.
 */
interface InlineEditField<T> {
  /** The draft: the value the control shows while it is open. */
  value: T
  onValueChange: (value: T, details: ChangeDetails<string>) => void
  /** Closing by Escape leaves the control open, and the next Escape puts the value back; closing any other way saves. */
  onOpenChange: (open: boolean, details: ChangeDetails<string>) => void
  size: InlineEditSize
}

/** The read view and the control: any value takes both; text has its own. */
interface InlineEditViews<T> {
  /** The value at rest, in the quiet box. */
  renderValue: (value: T) => ReactNode
  /** The Kino control that edits it, given the draft through `field`. */
  children: (field: InlineEditField<T>) => ReactNode
}

/*
 * One box that holds the text at rest and the field while editing, so the
 * text never moves: only the Input's border, ring and surface fade in around
 * it. At rest the box is quiet, with a tint under the pointer and with focus.
 */
const inlineEditBoxVariants = cva(
  [
    '[grid-area:control] not-data-editing:border-transparent not-data-editing:bg-transparent not-data-editing:shadow-none forced-colors:not-data-editing:border-[Canvas] dark:not-data-editing:bg-transparent',
    'not-data-editing:not-data-disabled:not-data-readonly:hover:bg-hover dark:not-data-editing:not-data-disabled:not-data-readonly:hover:bg-hover',
    // A table's row is lit under the pointer too, so there the tint is the row's own again, laid over it.
    'in-data-[slot=table-row]:not-data-editing:not-data-disabled:not-data-readonly:hover:bg-(--tint-lit) dark:in-data-[slot=table-row]:not-data-editing:not-data-disabled:not-data-readonly:hover:bg-(--tint-lit)',
    'not-data-editing:has-focus-visible:border-ring not-data-editing:has-focus-visible:bg-hover dark:not-data-editing:has-focus-visible:bg-hover data-disabled:opacity-50',
  ],
  {
    variants: {
      variant: {
        quiet: '',
        // While editing, the field ends where Save and Cancel begin: two small buttons, their gap and the space after them.
        actions: 'data-editing:pe-[calc(var(--control-height-xs)*2+--spacing(2))]',
      },
    },
    defaultVariants: { variant: 'quiet' },
  },
)

/*
 * While a control passed in is open, the box steps aside and the control
 * draws its own box, with its text where the text sat at rest: the box's
 * border and padding at rest are the control's.
 */
const ownControlClassName =
  'relative flex min-w-0 items-center gap-1 [grid-area:control] *:not-data-presentation:min-w-0 *:not-data-presentation:not-data-inline-edit-aside:flex-1'

/*
 * The text at rest and in the field share these, so they sit at the same
 * place to the pixel, at the size of what surrounds it, such as a heading.
 * Below the `md` breakpoint the field's text is at least 16px, as in the
 * Input, or iOS zooms the page when it takes focus; the text at rest keeps
 * its size, so a value in a row of small text doesn't stand out on a phone.
 */
const textClassName = 'min-h-(--field-height) w-full min-w-0 px-(--control-padding)'
const fieldTextClassName = 'max-md:text-[max(1rem,1em)]'

/*
 * Actions' pencil sits at the box's end, where Save and Cancel arrive. It
 * leaves as they arrive, and comes back as they finish going, so the two never
 * show in one place. At rest it shows under the pointer and with focus, and
 * always on a touch screen, which has no pointer to rest.
 */
const pencilPresenceClassName =
  'pointer-events-none absolute inset-y-0 end-0 flex items-center pe-(--control-padding) transition-[opacity,scale] duration-(--motion-exit-duration) ease-(--motion-exit-easing) not-data-shown:opacity-0 data-shown:delay-[calc(var(--motion-exit-duration)*0.9)] data-shown:duration-(--motion-enter-duration) data-shown:ease-(--motion-enter-easing) motion-safe:not-data-shown:scale-95'
const pencilClassName =
  'text-muted-foreground flex opacity-0 transition-opacity duration-(--motion-press-duration) ease-(--motion-press-easing) group-hover/input:opacity-100 group-has-focus-visible/input:opacity-100 pointer-coarse:opacity-100 [&_svg]:size-4'

/*
 * Quiet's mark sits right after the text, where the text ends, and rolls out
 * while the field is open; the text is only as wide as it needs, and a press
 * on the rest of the box edits it too.
 */
const markClassName =
  'flex shrink-0 items-center ps-1.5 pe-(--control-padding) group-data-editing/input:px-0 [&_svg]:size-4'

/*
 * Save and Cancel arrive with the field and leave with it, scaling where
 * they are and turning back from where they are, as the Input group's parts
 * show and hide. They sit over the box's end, where the pencil is at rest.
 */
const actionsClassName = cn(
  inputGroupPresence,
  // They wait a fifth of the pencil's exit, as Swap's content does, so the two never read at once.
  'pointer-events-none absolute inset-y-0 end-0 gap-0.5 data-shown:pointer-events-auto data-shown:delay-[calc(var(--motion-exit-duration)*0.2)]',
)

/*
 * A value that becomes a control in place: text renamed in a field, or any
 * value edited with the Kino control passed as `children`, such as a Select
 * or a Number input. A press, Enter or F2 opens it, with text picked whole;
 * an Enter the control leaves unused, a pick that closes its popup or a
 * press elsewhere saves, and Escape puts it back. Quiet saves at once: a
 * spinner follows the value while the save runs and a tick once it has
 * saved, and a save that fails puts the old value back with the error under
 * it, and editing again offers the value that failed. Actions keeps the
 * control open with Save's spinner until the save is done, and a save that
 * fails keeps it open with the error.
 */
function InlineEdit<T = string>(props: InlineEditProps<T>) {
  const {
    variant = 'quiet',
    value: valueProp,
    defaultValue,
    onValueChange,
    validate,
    editing: editingProp,
    defaultEditing = false,
    onEditingChange,
    label,
    placeholder,
    editLabel = `Edit ${label}`,
    disabled = false,
    readOnly = false,
    size = 'default',
    bleed = false,
    saveLabel = 'Save',
    cancelLabel = 'Cancel',
    savedLabel = 'Saved',
    failedLabel = variant === 'quiet'
      ? 'Couldn’t save. Edit it to try again.'
      : 'Couldn’t save. Try again.',
    className,
    ref,
    renderValue,
    children,
    ...rest
  } = props as InlineEditBaseProps<T> & Partial<InlineEditViews<T>>
  const quiet = variant === 'quiet'
  // A control passed in draws its own box while open; without one, the value is text, edited in the box.
  const ownControl = children !== undefined
  const [own, setOwn] = useState(defaultValue)
  // Text with no value given is empty text; any other value with none is the buyer's to give.
  const value = (
    valueProp !== undefined ? valueProp : (own ?? (ownControl ? own : ''))
  ) as T
  const [editing, setEditing] = useControllable(
    editingProp,
    defaultEditing,
    onEditingChange,
  )
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<InlineEditStatus>('idle')
  // Quiet: the value being saved, shown in place of the old one until the save ends.
  const [pending, setPending] = useState<Held<T> | null>(null)
  // Quiet: the value whose save failed, which the control offers again.
  const [failed, setFailed] = useState<Held<T> | null>(null)
  const spinning = useSpinner(status === 'saving')
  // The value on show: Quiet's value being saved, or the value. A commit is compared with it, so
  // a control opened again during a save neither saves the same value twice nor drops the old one put back.
  const shown = pending ? pending.value : value
  const opening = () => (quiet ? openingValue(failed, pending, value) : value)
  // What the control holds while open; the ref is read by a commit in the same event as a change, such as a pick.
  const [draft, setDraft] = useState(opening)
  const draftRef = useRef(draft)
  const [openFor, setOpenFor] = useState(editing)
  if (openFor !== editing) {
    setOpenFor(editing)
    // Every edit starts from the value, or from the one that failed.
    if (editing) setDraft(opening())
  }
  useLayoutEffect(() => {
    draftRef.current = draft
  }, [draft])
  const changeDraft = (next: T) => {
    draftRef.current = next
    setDraft(next)
    setError(null)
  }
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const hintId = useId()
  // Focus goes back to the value after a key or a pick; after a press elsewhere it stays there.
  const returnFocus = useRef(false)
  const run = useRef(0)
  // The save that is running and had to wait, for an agent's edit to wait on too.
  const saving = useRef<Promise<void> | undefined>(undefined)

  const wasEditing = useRef(editing)
  // A control open from the first paint doesn't take focus, as nothing moves then; one that opens later does.
  const openSinceMount = useRef(editing)
  useLayoutEffect(() => {
    if (editing === wasEditing.current) return
    wasEditing.current = editing
    openSinceMount.current = false
    if (!editing && returnFocus.current) buttonRef.current?.focus()
    returnFocus.current = false
    // A control passed in takes focus as it opens, unless it took it itself, as a list that opens does.
    const root = rootRef.current
    if (!editing || !ownControl || !root || root.contains(document.activeElement)) return
    // Text first, so a Number input's or a Tag input's buttons never take it before their text.
    const control =
      root.querySelector<HTMLElement>(textControl) ??
      root.querySelector<HTMLElement>(focusableControl)
    control?.focus()
    if (control instanceof HTMLInputElement) control.select()
    // A browser puts a text area's caret before its first letter.
    else if (control instanceof HTMLTextAreaElement) {
      control.setSelectionRange(control.value.length, control.value.length)
    }
  }, [editing, ownControl])

  // Quiet's tick shows for a moment, then the value stands alone again.
  useEffect(() => {
    if (status !== 'saved') return
    const timer = setTimeout(() => setStatus('idle'), 2000)
    return () => clearTimeout(timer)
  }, [status])

  // A save that ends after the component has gone changes nothing.
  useEffect(() => () => void (run.current += 1), [])

  // Actions' control waits for its save; Quiet's can be edited again while one runs.
  const waiting = !quiet && status !== 'idle'

  const save = (next: T, details: ChangeDetails<EditInPlaceReason>) => {
    const id = ++run.current
    const uncontrolled = valueProp === undefined
    setStatus('saving')
    if (quiet) setPending({ value: next })
    let done: (failure?: Error) => void = () => {}
    saving.current = undefined
    settle(
      () => {
        const result = onValueChange?.(next, details)
        if (result instanceof Promise) {
          const wait = new Promise<void>((resolve, reject) => {
            done = (failure) => (failure ? reject(failure) : resolve())
          })
          // Only an agent's edit waits on it: a person's save that fails says so in place.
          wait.catch(() => {})
          saving.current = wait
        }
        return result
      },
      (ok, waited) => {
        done(ok ? undefined : new Error(failedLabel))
        if (run.current !== id) return
        setPending(null)
        setStatus(settledStatus(variant, ok, waited))
        if (ok) {
          if (uncontrolled) setOwn(next)
          if (waited) announce(savedLabel)
        } else {
          // The error line reads out a new message only; the same failure
          // again, from a second try, is said here.
          if (error === failedLabel) announce(failedLabel)
          setError(failedLabel)
          if (quiet) setFailed({ value: next })
        }
      },
    )
  }

  /** What closing the control puts back, before a save that follows starts. */
  const closing = (follow: boolean) => {
    setError(null)
    setFailed(null)
    setStatus((now) => (now === 'failed' ? 'idle' : now))
    returnFocus.current = follow
  }

  /** Whether a commit of `next` closes the control, saving it when it changed. */
  const commit = (next: T, details: { reason: EditInPlaceReason }) => {
    if (waiting) return false
    const follow = details.reason !== 'focus-out'
    const outcome = inlineEditOutcome(next, shown, validate)
    if (outcome.kind === 'invalid') {
      // A value that can't be saved is put back when focus leaves: a control
      // left open without focus could no longer be closed with Escape.
      if (!follow) {
        closing(false)
        return true
      }
      setError(outcome.message)
      return false
    }
    if (outcome.kind === 'unchanged') {
      closing(follow)
      return true
    }
    // Quiet closes at once and shows the save beside the value; Actions keeps the control open until it's done.
    if (quiet) closing(follow)
    else setError(null)
    edit.api.save(outcome.value, details)
    return quiet
  }

  const edit = usePrimitive(editInPlace, {
    value: shown,
    // The primitive holds values of any kind; they are this component's `T`, as it hands them in.
    onValueChange: (next, details) => save(next as T, details),
    editing,
    onEditingChange: setEditing,
    opening: () => textOf(opening()),
    draft: () => draftRef.current,
    // An agent's value comes in through here, as a person's pick would.
    commit: (next, details) => commit(next as T, details),
    onCancel: () => closing(true),
    saving: () => saving.current,
    busy: waiting,
    openSinceMount: () => openSinceMount.current,
    disabled,
    readOnly,
  })

  // Actions: a save that worked closes the control once the spinner has shown long enough to read.
  useEffect(() => {
    if (status !== 'closing' || spinning) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the spinner's hold ends on a timer, and the control closes after it
    setStatus('idle')
    // Focus follows the control closing only when it is still inside: a
    // person who moved on while the save ran keeps their place.
    returnFocus.current = rootRef.current?.contains(document.activeElement) ?? false
    edit.api.edit.cancel()
  }, [status, spinning, edit])

  const field: InlineEditField<T> = {
    value: draft,
    onValueChange: changeDraft,
    onOpenChange: (open, details) => {
      if (open) return
      const end = endOf(details.reason)
      // A pick's click isn't an event ui-sdk's `imperative` names, so it goes without.
      if (end.kind === 'save')
        edit.api.finish(
          end.reason,
          end.reason === 'imperative' ? undefined : details.event,
        )
    },
    size,
  }

  const mark = inlineEditMark(status, spinning)
  // The Field's control, once the text field opens.
  const control = useFieldProps(rest)
  const controlRef = control.props.ref
  const inputRefs = useMemo(() => mergeRefs(ref, controlRef), [ref, controlRef])

  // Save keeps its spinner or its tick while it leaves with the control, so
  // nothing in it changes on the way out.
  const saveLoading = status === 'saving' || spinning
  const [heldLoading, setHeldLoading] = useState(saveLoading)
  if (editing && heldLoading !== saveLoading) setHeldLoading(saveLoading)

  const empty = isBlank(shown)
  const readValue = renderValue ? (
    <Swap>
      {empty && placeholder ? (
        <span className='text-muted-foreground'>{placeholder}</span>
      ) : (
        renderValue(shown)
      )}
    </Swap>
  ) : (
    <SwapText
      text={textOf(shown) || placeholder || ''}
      className={cn(empty && 'text-muted-foreground')}
    />
  )
  const readClassName = cn(
    textClassName,
    'flex items-center text-start',
    // Quiet's value is as wide as it needs, with its mark after it;
    // Actions' leaves room at its end for the pencil.
    quiet
      ? 'w-auto flex-initial pe-0'
      : 'pe-[calc(var(--control-padding)*2+--spacing(4))]',
  )

  const cancelButton = (
    <InputGroupButton
      size='icon-xs'
      aria-label={cancelLabel}
      disabled={waiting}
      onClick={() => edit.api.cancel()}
    >
      <IconPlaceholder
        lucide='XIcon'
        tabler='IconX'
        hugeicons='Cancel01Icon'
        phosphor='XIcon'
        remixicon='RiCloseLine'
        aria-hidden
      />
    </InputGroupButton>
  )
  const saveButton = (
    <InputGroupButton
      size='icon-xs'
      aria-label={saveLabel}
      loading={editing ? saveLoading : heldLoading}
      onClick={(event) => edit.api.finish('imperative', event.nativeEvent)}
    >
      <IconPlaceholder
        lucide='CheckIcon'
        tabler='IconCheck'
        hugeicons='Tick02Icon'
        phosphor='CheckIcon'
        remixicon='RiCheckLine'
        aria-hidden
      />
    </InputGroupButton>
  )

  return (
    <Field
      ref={rootRef}
      data-inline-edit=''
      data-variant={variant}
      invalid={error !== null}
      className={cn('min-w-0', bleed && '-ms-(--control-padding)', className)}
    >
      {editing && ownControl ? (
        // Names the control passed in, as the text field's own label names it.
        <FieldLabel className='sr-only'>{label}</FieldLabel>
      ) : null}
      {usePart(
        edit,
        'root',
        {},
        {
          'aria-label': label,
          // A press on the box beside the text, such as on the invalid mark, keeps the caret in the field.
          onPointerDown: editing && !ownControl ? focusControl : undefined,
          // At rest, a press on the box beside the value edits it, as a press on the value does.
          onClick: (event: MouseEvent<HTMLDivElement>) => {
            if (
              !editing &&
              !readOnly &&
              !buttonRef.current?.contains(event.target as Node)
            ) {
              edit.api.open('imperative', event.nativeEvent)
            }
          },
          className:
            editing && ownControl
              ? ownControlClassName
              : cn(inputBoxVariants({ size }), inlineEditBoxVariants({ variant })),
          children: (
            <>
              {editing ? (
                ownControl ? (
                  <InlineEditControl render={children} field={field} />
                ) : (
                  <>
                    <InlineEditInput
                      {...control.props}
                      ref={inputRefs}
                      aria-label={label}
                      placeholder={placeholder}
                      readOnly={waiting}
                      // Without a control passed in, the value is text: `T` is `string`, as the props' type says.
                      onChange={(event) => changeDraft(event.currentTarget.value as T)}
                      className={cn(
                        textClassName,
                        fieldTextClassName,
                        'bg-transparent placeholder:text-muted-foreground focus-visible:outline-hidden',
                      )}
                    />
                    <InputInvalidIcon />
                  </>
                )
              ) : readOnly ? (
                <span className={readClassName}>{readValue}</span>
              ) : (
                <InlineEditText
                  ref={buttonRef}
                  aria-describedby={hintId}
                  aria-busy={status === 'saving' || undefined}
                  disabled={disabled}
                  className={cn(
                    readClassName,
                    'cursor-text focus-visible:outline-hidden disabled:cursor-default',
                  )}
                >
                  {readValue}
                </InlineEditText>
              )}
              {quiet ? (
                // Said by the status region and the description, not as part of the value's name.
                <span aria-hidden data-inline-edit-aside='' className={markClassName}>
                  <Swap roll>
                    {mark && !editing ? noticeIcon(mark, undefined) : null}
                  </Swap>
                </span>
              ) : readOnly ? null : (
                <span
                  aria-hidden
                  data-inline-edit-aside=''
                  data-shown={editing ? undefined : ''}
                  className={pencilPresenceClassName}
                >
                  <span className={pencilClassName}>
                    <IconPlaceholder
                      lucide='PencilIcon'
                      tabler='IconPencil'
                      hugeicons='PencilEdit01Icon'
                      phosphor='PencilSimpleIcon'
                      remixicon='RiPencilLine'
                      aria-hidden
                    />
                  </span>
                </span>
              )}
              {quiet || readOnly ? null : ownControl ? (
                // Beside a control passed in, which draws its own box, they come and go with it.
                editing ? (
                  <InputGroupAddon
                    align='inline-end'
                    data-inline-edit-aside=''
                    className='gap-0.5 p-0'
                    onMouseDown={(event) => event.preventDefault()}
                  >
                    {cancelButton}
                    {saveButton}
                  </InputGroupAddon>
                ) : null
              ) : (
                <InputGroupAddon
                  align='inline-end'
                  data-shown={editing ? '' : undefined}
                  // At rest they are gone from the tab order and from screen readers, and fade out where they are.
                  inert={!editing}
                  className={actionsClassName}
                  // The field keeps focus through a press on Save or Cancel, so
                  // the press is never a press elsewhere, which saves.
                  onMouseDown={(event) => event.preventDefault()}
                >
                  {cancelButton}
                  {saveButton}
                </InputGroupAddon>
              )}
            </>
          ),
        },
        'div',
      )}
      <FieldError>{error}</FieldError>
      <span id={hintId} hidden>
        {status === 'failed' ? `${editLabel}. ${failedLabel}` : editLabel}
      </span>
    </Field>
  )
}

/** Where a control passed in takes focus as it opens: its text, or else the first part that takes it. */
const textControl =
  'input:not([type=hidden], [aria-hidden=true], :disabled), textarea:not(:disabled)'
const focusableControl =
  'select:not(:disabled), button:not(:disabled), [tabindex]:not([tabindex="-1"])'

/** The props every Inline edit takes; `children` and `renderValue` are in `InlineEditProps`. */
type InlineEditBaseProps<T> = Omit<
  PartProps<'input'>,
  | 'value'
  | 'defaultValue'
  | 'onChange'
  | 'className'
  | 'placeholder'
  | 'disabled'
  | 'readOnly'
  | 'size'
  | 'aria-label'
  | 'render'
  | 'children'
> & {
  variant?: InlineEditVariant
  value?: T
  defaultValue?: T
  /**
   * Saves a new value, text trimmed, with who asked for it in
   * `details.source`. A promise shows the save running until it settles; a
   * rejection or a throw shows `failedLabel` and keeps the old value.
   */
  onValueChange?: (value: T, details: ChangeDetails<EditInPlaceReason>) => unknown
  /** The message to show for a value that can't be saved, or nothing for one that can. */
  validate?: (value: T) => string | null | undefined
  /** Whether the control shows, for a Rename item elsewhere that opens it. */
  editing?: boolean
  defaultEditing?: boolean
  onEditingChange?: (editing: boolean) => void
  /** What the value is, such as "Project name": the control's name, and part of the value's description. */
  label: string
  /** Shown, muted, in place of an empty value: `null`, `''` or `[]`. */
  placeholder?: string
  /** What pressing the value does, read after the value itself. `Edit {label}` by default. */
  editLabel?: string
  disabled?: boolean
  /** The value shows in its box and doesn't open. */
  readOnly?: boolean
  /** The box's size, and the size handed to the control: `lg` for a key fact. */
  size?: InlineEditSize
  /** The box reaches back past its value's start by the control padding, so the value lines up with the text around it. */
  bleed?: boolean
  /** Actions' Save button. */
  saveLabel?: string
  /** Actions' Cancel button. */
  cancelLabel?: string
  /** What a screen reader hears once a save that took a moment has worked. */
  savedLabel?: string
  failedLabel?: string
  /** For layout: the control and its box take their parent's width. */
  className?: string
}

/** Text needs no views; any other value takes `renderValue` and `children`. */
type InlineEditProps<T> = InlineEditBaseProps<T> &
  ([T] extends [string] ? Partial<InlineEditViews<T>> : InlineEditViews<T>)

/** The control passed in, given the draft. */
function InlineEditControl<T>({
  render,
  field,
}: {
  render: InlineEditViews<T>['children']
  field: InlineEditField<T>
}) {
  return render(field)
}

/** The text field, filled and focused with its text picked as it opens. */
function InlineEditInput(props: PartProps<'input'>) {
  return usePart(editInPlace, 'input', {}, props, 'input')
}

/** The value at rest, a button that opens the control: a press, Enter or F2. */
function InlineEditText(props: PartProps<'button'>) {
  return usePart(editInPlace, 'text', {}, props, 'button')
}

/** Text with the space around it trimmed; any other value as it is. */
function trimmed<T>(value: T): T {
  // Trimming text gives text, which a `T` that holds text takes.
  return (typeof value === 'string' ? value.trim() : value) as T
}

/** The text field's text for a value: text as it is, anything else none. */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** What a commit of `draft` over `value` does: nothing, an error to show, or a save, text trimmed. */
function inlineEditOutcome<T>(
  draft: T,
  value: T,
  validate?: (value: T) => string | null | undefined,
): InlineEditOutcome<T> {
  const next = trimmed(draft)
  // An empty value is one state, whether it is none, no text or an empty list.
  if (sameValue(next, value)) return { kind: 'unchanged' }
  const message = validate?.(next)
  if (message) return { kind: 'invalid', message }
  return { kind: 'save', value: next }
}

/**
 * How a control's popup closing, by `reason`, ends the edit: a press
 * elsewhere saves and leaves focus where it went; Escape closes only the
 * list, as in any combobox, and the next Escape puts the value back; focus
 * moving on, as Tab moves it, and another window taking focus end nothing
 * here, since the box saves once focus has left it, and not before, or Tab
 * would land on the value that takes the control's place; any other close,
 * such as a pick, saves and puts focus back on the value.
 */
function endOf(reason: string): InlineEditEnd {
  if (reason === 'escape-key' || reason === 'window-blur' || reason === 'focus-out')
    return { kind: 'none' }
  if (reason === 'outside-press') return { kind: 'save', reason: 'focus-out' }
  return { kind: 'save', reason: 'imperative' }
}

/** The status once a save has ended, by whether it worked and whether it had to wait. */
function settledStatus(
  variant: InlineEditVariant,
  ok: boolean,
  waited: boolean,
): InlineEditStatus {
  if (variant === 'actions') return ok ? 'closing' : 'idle'
  if (!ok) return 'failed'
  return waited ? 'saved' : 'idle'
}

/** What Quiet's control opens with: the value that failed, then the value being saved, then the value. */
function openingValue<T>(failed: Held<T> | null, pending: Held<T> | null, value: T): T {
  return (failed ?? pending ?? { value }).value
}

/**
 * Quiet's mark after the value: the spinner while it shows (it holds a moment
 * after a save ends), then the tick or the error.
 */
function inlineEditMark(
  status: InlineEditStatus,
  spinning: boolean,
): 'loading' | 'success' | 'error' | null {
  if (spinning) return 'loading'
  if (status === 'saved') return 'success'
  if (status === 'failed') return 'error'
  return null
}

export {
  endOf,
  InlineEdit,
  inlineEditBoxVariants,
  inlineEditMark,
  inlineEditOutcome,
  openingValue,
  settledStatus,
}
export type {
  InlineEditField,
  InlineEditOutcome,
  InlineEditProps,
  InlineEditSize,
  InlineEditStatus,
  InlineEditVariant,
  InlineEditViews,
}
