import type { ReactNode } from 'react'

/*
 * What a control acts on, heard after the words it shows: a row's "Retry"
 * is "Retry Sync audit logs" to a screen reader and an agent, so names stay
 * apart on a screen with many rows. It sits in the control's text rather than
 * an `aria-label`, so the name starts with the words a person sees and says,
 * whatever else the control shows, such as the key it answers to.
 */

/** Hidden words in a control's name, after its visible label. Start them with a space. */
function Subject({ children }: { children: ReactNode }) {
  return <span className='sr-only'>{children}</span>
}

export { Subject }
