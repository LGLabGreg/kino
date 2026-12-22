import { FOLLOWS_TRANSITION, roleDuration } from '@/registry/lib/resize'
import {
  type FocusEvent,
  type PointerEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react'

/*
 * Whether something that changes on its own, such as a marquee's drift or a
 * logo that swaps, may change now: it holds while a mouse is over it, while
 * a finger or a pen presses it (there is no hover), and while anything
 * inside has focus a person can see, so nothing moves while someone reads
 * by keyboard: focus left behind by a press, or put back after a popup
 * closes, holds nothing once the pointer has gone.
 *
 *   const hold = useHold()
 *   <div {...hold.handlers}>…</div>
 *   useEffect(() => { if (hold.running) … }, [hold.running])
 */
function useHold() {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const handlers = {
    onPointerEnter: (event: PointerEvent) =>
      event.pointerType === 'mouse' && setHovered(true),
    onPointerDown: () => setHovered(true),
    onPointerUp: (event: PointerEvent) =>
      event.pointerType !== 'mouse' && setHovered(false),
    onPointerCancel: () => setHovered(false),
    onPointerLeave: () => setHovered(false),
    onFocus: (event: FocusEvent) =>
      setFocused(
        event.target instanceof Element && event.target.matches(':focus-visible'),
      ),
    onBlur: (event: FocusEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
    },
  }
  return { running: !hovered && !focused, handlers }
}

/**
 * Calls `turn` every `every` `layout` durations while `running`, the element
 * is in view and the page is shown, such as a logo that swaps or a pulse
 * that runs: the next turn of something that changes on its own.
 */
function useTurns(
  ref: RefObject<Element | null>,
  running: boolean,
  every: number,
  turn: () => void,
) {
  const turnRef = useRef(turn)
  useEffect(() => {
    turnRef.current = turn
  })
  const shown = useShown(ref)
  useEffect(() => {
    const element = ref.current
    if (!element || !running || !shown) return
    // The wait is `layout`'s, so a slower feel lengthens it too.
    let clock: Animation | undefined
    const schedule = () => {
      const wait = roleDuration(element, 'layout') * every
      if (!(wait > 0)) return
      const next = element.animate([], { duration: wait, id: FOLLOWS_TRANSITION })
      clock = next
      next.finished.then(
        () => {
          if (clock !== next) return
          turnRef.current()
          schedule()
        },
        // Cancelled: held, out of view or gone.
        () => {},
      )
    }
    schedule()
    return () => clock?.cancel()
  }, [ref, running, shown, every])
}

/**
 * Calls `onChange` with whether `element` is in view and its page is
 * shown, first once the browser has looked, then on each change of either.
 * Returns what stops it.
 */
function watchShown(element: Element, onChange: (shown: boolean) => void): () => void {
  let inView = false
  const report = () => onChange(inView && !document.hidden)
  const sight = new IntersectionObserver((entries) => {
    // One that came and went since the last report has an entry for each: the last is now.
    inView = entries[entries.length - 1]?.isIntersecting ?? false
    report()
  })
  sight.observe(element)
  document.addEventListener('visibilitychange', report)
  return () => {
    sight.disconnect()
    document.removeEventListener('visibilitychange', report)
  }
}

/**
 * Whether an element is in view and its page is shown, so what runs on its
 * own, such as a loop, stops while nobody can see it.
 */
function useShown(ref: RefObject<Element | null>): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const element = ref.current
    return element ? watchShown(element, setShown) : undefined
  }, [ref])
  return shown
}

export { useHold, useShown, useTurns, watchShown }
