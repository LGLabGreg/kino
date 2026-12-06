'use client'

import { type RefObject, useLayoutEffect, useRef } from 'react'

/** The order a step that arrives looks for what takes focus: its field, then its heading, then the step itself. */
const FOCUS_ORDER = [
  '[data-autofocus]',
  '[data-focus-heading]',
  '[data-focus-step]',
] as const

/** What takes focus in `root` as a step arrives, passing over content still leaving, which is inert. */
function focusTarget(root: ParentNode): HTMLElement | null {
  for (const selector of FOCUS_ORDER) {
    const target = [...root.querySelectorAll<HTMLElement>(selector)].find(
      (element) => !element.closest('[inert]'),
    )
    if (!target) continue
    return target.matches('input, button, [tabindex]')
      ? target
      : target.querySelector<HTMLElement>('input, button')
  }
  return null
}

/**
 * Moves focus into a new step once it has arrived, but never on load, where
 * focus belongs to the page: to the step's field marked `data-autofocus`,
 * else its heading marked `data-focus-heading`, else the step marked
 * `data-focus-step`. Content still leaving is inert and passed over. Given
 * `field`, the input of that name takes focus whenever it changes, such as
 * a field the person has to fill. Given `own`, it watches that element, for
 * a part that holds its own ref.
 */
function useFocusStep<Element extends HTMLElement = HTMLElement>(
  step: string,
  field: string | null = null,
  own?: RefObject<Element | null>,
) {
  const fallback = useRef<Element>(null)
  const ref = own ?? fallback
  // The step focus last followed: an effect that runs again for the same
  // step, as React's Strict Mode runs it, moves nothing.
  const followed = useRef(step)
  useLayoutEffect(() => {
    if (followed.current === step) return
    followed.current = step
    if (ref.current) focusTarget(ref.current)?.focus({ preventScroll: true })
  }, [step, ref])
  useLayoutEffect(() => {
    if (!field) return
    ref.current?.querySelector<HTMLInputElement>(`input[name=${field}]`)?.focus()
  }, [field, ref])
  return ref
}

export { focusTarget, useFocusStep }
