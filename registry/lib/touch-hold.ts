/*
 * A finger's press on a control that slides sideways, on a page that scrolls
 * up and down: the press waits, with nothing changed, until the finger moves
 * sideways or lifts, so a swipe that starts on the control still scrolls.
 */

/** How far a finger moves sideways before its press is the control's, in px. */
const SLOP = 3

type Press = Pick<
  PointerEvent,
  'pointerId' | 'pointerType' | 'isPrimary' | 'clientX' | 'clientY'
>

/** One control's press. The control sets `touch-action: pan-y`, and passes its pointer events here. */
export function createTouchHold<E extends Press>() {
  let press: E | null = null
  const take = () => {
    const held = press
    press = null
    return held
  }
  return {
    /** Whether a press waits now. */
    get waiting() {
      return press !== null
    },
    /** Whether the press that just landed waits: a finger's or a pen's does, a mouse's is the control's at once. */
    down(event: E) {
      press = event.pointerType === 'mouse' || !event.isPrimary ? null : event
      return press !== null
    },
    /** The press, once this move makes it the control's: farther sideways than up or down. */
    move(event: E) {
      if (!press || press.pointerId !== event.pointerId) return null
      const x = Math.abs(event.clientX - press.clientX)
      return x >= SLOP && x > Math.abs(event.clientY - press.clientY) ? take() : null
    },
    /** The press that still waited as the finger lifted, a tap, or as the browser took it to scroll. */
    end(event: E) {
      return press?.pointerId === event.pointerId ? take() : null
    },
  }
}
