'use client'

import { inputGroupPresence } from '@/registry/components/kino/input-group'
import { KbdGroup } from '@/registry/components/kino/kbd'
import { useAriaKeyshortcuts, useShortcut } from '@/registry/lib/keys'
import { markMounted } from '@/registry/lib/refs'

import { cn } from '@/lib/utils'

/*
 * Keys that focus a text field from anywhere on the page, as the Search field
 * and the Autocomplete take them: the field says them as `aria-keyshortcuts`,
 * and its end shows them while it is empty, not focused and not disabled.
 */

/**
 * Registers `keys` to focus and select `input`, and returns a ref for the
 * input that says them as `aria-keyshortcuts`. A press does nothing while the
 * input is disabled, by its own prop or a disabled `<fieldset>`.
 */
function useFieldShortcut(
  keys: string | undefined,
  input: HTMLInputElement | null,
  disabled = false,
) {
  useShortcut(
    disabled || !input ? undefined : keys,
    () => {
      if (!input || input.matches(':disabled')) return
      input.focus()
      input.select()
    },
    input,
  )
  return useAriaKeyshortcuts(disabled ? null : keys)
}

/**
 * The keys at the end of a field in an Input group, `shown` while it is empty
 * and not focused. They fade and scale as the group's other parts do, leave
 * the row while hidden so their room goes to the text, and stay hidden on a
 * touch screen, which has no keys to press, and in a disabled field.
 */
function FieldShortcut({ keys, shown }: { keys: string; shown: boolean }) {
  return (
    <KbdGroup
      ref={markMounted}
      data-field-shortcut=''
      data-shown={shown ? '' : undefined}
      aria-hidden
      keys={keys}
      className={cn(
        inputGroupPresence,
        'me-1 text-xs not-data-shown:hidden pointer-coarse:hidden group-has-[input:disabled]/input:hidden data-mounted:starting:opacity-0 motion-safe:data-mounted:starting:scale-95',
      )}
    />
  )
}

export { FieldShortcut, useFieldShortcut }
