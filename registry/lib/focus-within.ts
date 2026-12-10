import { useEffect, useState } from 'react'

/** Whether focus is in `element`, followed as it moves. False until there is an element. */
export function useFocusWithin(element: HTMLElement | null): boolean {
  const [within, setWithin] = useState(false)
  useEffect(() => {
    if (!element) return undefined
    const enter = () => setWithin(true)
    const leave = (event: FocusEvent) =>
      setWithin(
        event.relatedTarget instanceof Node && element.contains(event.relatedTarget),
      )
    element.addEventListener('focusin', enter)
    element.addEventListener('focusout', leave)
    return () => {
      element.removeEventListener('focusin', enter)
      element.removeEventListener('focusout', leave)
    }
  }, [element])
  return within
}
