import {
  type ChangeDetails,
  createChange,
  createInlineEdit,
  definePrimitive,
  type InlineEditReason,
  isComposing,
} from '@ui-sdk/core'

/*
 * A value that becomes a control in place, built on ui-sdk's `createInlineEdit`:
 * the Inline edit's primitive. The component around it owns the value, the
 * draft, the save and whether the control is open, and passes them in as
 * options; this says when the control opens, fills the text field when the
 * control is one, hears an Enter or Escape the control leaves unused and
 * focus leaving, and hands each commit of the draft to `commit`, which says
 * whether the control closes. `createInlineEdit` holds the session and puts
 * focus back; the text it edits goes unused, since the value can be any
 * kind. An agent sets it with `setValue`, as a person who picked the value
 * and pressed Enter would.
 */

/** Why a value was saved: a key, focus leaving, or code and agents (`imperative`). */
type EditInPlaceReason = InlineEditReason

type EditInPlaceOptions = {
  /** The value on show. */
  value?: unknown
  /** Saves a value: called through `save`, with who asked for it in `details.source`. */
  onValueChange?: (value: unknown, details: ChangeDetails<EditInPlaceReason>) => void
  /** Whether the field is open. */
  editing?: boolean
  onEditingChange?: (editing: boolean) => void
  /** The text the text field opens with. */
  opening?: () => string
  /** The draft: what the control holds now. */
  draft?: () => unknown
  /**
   * Decides a commit of `value`: saves it through `save`, or doesn't, and
   * says whether the control closes. Without it, the value is saved.
   */
  commit?: (
    value: unknown,
    details: { reason: EditInPlaceReason; event?: Event },
  ) => boolean
  /** The control closes without saving, by Escape or a Cancel. */
  onCancel?: () => void
  /** The save the last commit started, while it runs: an agent's rename waits for it. */
  saving?: () => Promise<void> | undefined
  /** A save is running that the field waits for: Escape does nothing. */
  busy?: boolean
  /** Whether the field has been open since the component mounted, so it leaves focus where it is. */
  openSinceMount?: () => boolean
  disabled?: boolean
  /** The value shows and doesn't open: neither a press nor an agent edits it. */
  readOnly?: boolean
}

/** The one value this edits, as `createInlineEdit` names what it edits. */
const TEXT = 'text'

const editInPlace = definePrimitive({
  name: 'inline-edit',
  options: {
    value: 'value',
    onValueChange: 'callback',
    editing: 'boolean',
    onEditingChange: 'callback',
    opening: 'value',
    draft: 'value',
    commit: 'action',
    onCancel: 'callback',
    saving: 'value',
    busy: 'boolean',
    openSinceMount: 'value',
    disabled: 'boolean',
    readOnly: 'boolean',
  },
  controlled: ['value'],
  state: (options: EditInPlaceOptions) => ({
    value: options.value as unknown,
    session: options.editing ? TEXT : (null as string | null),
    disabled: !!options.disabled,
    readOnly: !!options.readOnly,
  }),
  sync: (options) => ({
    ...(options.value === undefined ? {} : { value: options.value }),
    ...(options.editing === undefined ? {} : { session: options.editing ? TEXT : null }),
    disabled: !!options.disabled,
    readOnly: !!options.readOnly,
  }),
  api: (context) => {
    const { store, options } = context
    const change = createChange(context)
    const save = (
      value: unknown,
      details: { reason: EditInPlaceReason; event?: Event },
    ) => change('value', value, details)
    const decide = (
      value: unknown,
      details: { reason: EditInPlaceReason; event?: Event },
    ) => {
      if (options().readOnly) return false
      return options().commit?.(value, details) ?? save(value, details)
    }
    const edit = createInlineEdit(context, {
      key: 'session',
      // The text field is filled with `opening`, and a commit is decided before `end`, so its text goes unused.
      value: () => '',
      commit: () => true,
      disabled: () => !!options().disabled || !!options().readOnly,
    })
    /** Commits the draft, and closes the control when the commit says so. */
    const finish = (reason: EditInPlaceReason, event?: Event) => {
      if (!store.get().session) return false
      if (!decide(options().draft?.(), { reason, event })) return false
      // Still open: a commit that waits for its save, as Actions' does, closes it later.
      if (store.get().session) edit.end(reason, event)
      return true
    }
    return {
      edit,
      save,
      finish,
      /** Opens the control, as a press on the value does. */
      open: (reason: EditInPlaceReason = 'imperative', event?: Event) =>
        edit.start(TEXT, { reason, event }),
      /**
       * Saves `value` as if it was picked and Enter pressed: an agent's edit.
       * A save that takes a while returns its promise, which fails with the
       * reason the save failed.
       */
      setValue: (
        value: unknown,
        details: { reason?: EditInPlaceReason; event?: Event } = {},
      ) => {
        const reason = details.reason ?? 'imperative'
        const done = decide(value, { reason, event: details.event })
        if (done && store.get().session) edit.end(reason, details.event)
        return options().saving?.() ?? done
      },
      /** Closes the control without saving, unless a save it waits for runs. */
      cancel: () => {
        if (options().busy || !store.get().session) return
        options().onCancel?.()
        edit.cancel()
      },
      /** What the text field opens with. */
      opening: () => options().opening?.() ?? '',
      /** Tells the owner the field opened or closed. */
      notify: (editing: boolean) => options().onEditingChange?.(editing),
      /** Whether the field is the one open since the component mounted. */
      openSinceMount: () => options().openSinceMount?.() ?? false,
    }
  },
  slots: (slot) => ({
    root: slot({
      attrs: (state) => ({
        role: 'group',
        'data-editing': state.session ? '' : undefined,
        'data-disabled': state.disabled ? '' : undefined,
        'data-readonly': state.readOnly ? '' : undefined,
      }),
      on: {
        // An Escape or Enter the control leaves unused, from anywhere in the
        // box, its buttons included: Escape puts the value back, closing only
        // the control, not a dialog it sits in, and Enter saves (Mod+Enter in
        // a text area, where Enter starts a line).
        keydown: (event, { api, store }) => {
          if (!store.get().session || event.defaultPrevented || isComposing(event)) return
          if (event.key === 'Escape') {
            // A control with its list open closes the list first, as any
            // combobox does; its popup layer hears the key after the box.
            if (expanded(event.target)) return
            event.preventDefault()
            event.stopPropagation()
            api.cancel()
          } else if (event.key === 'Enter' && endsWithEnter(event)) {
            event.preventDefault()
            // A held Enter would open the control it just closed.
            if (!event.repeat) api.finish('enter-key', event)
          }
        },
        // Focus that leaves the box, its buttons and popups included, saves; another window taking focus isn't a press elsewhere.
        focusout: (event, { api, store, el }) => {
          if (!store.get().session || !document.hasFocus()) return
          if (el?.contains(event.relatedTarget as Node | null)) return
          api.finish('focus-out', event)
        },
      },
      // The owner hears the field open and close, however it happened.
      bind: (_el, { store, api }) => {
        let open = store.get().session !== null
        return store.subscribe(() => {
          const now = store.get().session !== null
          if (now === open) return
          open = now
          api.notify(now)
        })
      },
    }),
    input: slot({
      bind: (el, { api }) => {
        const input = el as HTMLInputElement
        // `bindInput` focuses the field, which is right for one that opens
        // now; one open from the first paint leaves focus where it is, so
        // its focus and select, which focuses too, wait for a person.
        const still = api.openSinceMount()
        if (still) {
          input.focus = () => {}
          input.select = () => {}
        }
        const unbind = api.edit.bindInput(input)
        if (still) {
          delete (input as Partial<HTMLInputElement>).focus
          delete (input as Partial<HTMLInputElement>).select
        }
        input.value = api.opening()
        // Picked from the end back, with the start in view, so a long text stays where it was.
        input.setSelectionRange(0, input.value.length, 'backward')
        input.scrollLeft = 0
        return unbind
      },
    }),
    text: slot({
      attrs: () => ({ type: 'button' }),
      press: ({ api }, event) => api.open('imperative', event),
      on: {
        keydown: (event, { api }) => {
          // A held key repeats its press, which would save the field it just opened.
          if (event.repeat && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault()
          } else if (event.key === 'F2') {
            event.preventDefault()
            api.open('edit-key', event)
          }
        },
      },
    }),
  }),
  agent: { actions: ['setValue'] },
})

/** Whether the element a key went to has its popup open. */
function expanded(target: EventTarget | null) {
  return target instanceof Element && target.getAttribute('aria-expanded') === 'true'
}

/** Whether an Enter ends the edit: any Enter, but in a text area only with Mod, since there it starts a line. */
function endsWithEnter(event: KeyboardEvent) {
  if (!(event.target instanceof HTMLTextAreaElement)) return true
  return event.metaKey || event.ctrlKey
}

export { editInPlace }
export type { EditInPlaceOptions, EditInPlaceReason }
