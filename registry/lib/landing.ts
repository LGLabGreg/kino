import { controlIn, keepFocusOn, usable } from '@/registry/lib/focus-lost'
import { scrollerOf } from '@/registry/lib/scroll'

/*
 * Where a move to another page lands, for an area that scrolls inside a frame,
 * which no router looks after: on the element the address's hash names, at the
 * top with focus on the title, or, on the way back, where the person left it.
 * It knows no router. Its caller says where the page is now, and calls again
 * on each move, in a layout effect, once the new page is on the document.
 *
 *   const landing = createLanding({ scroller, title: () => titleRef.current })
 *   landing.arrive({ key, path, hash, rest })
 */

/** Where the person is, in plain values from any router. */
interface Place {
  /** The history entry's own: new on each move, the same on the way back to it. */
  key: string
  /** The page's address, with no search and no hash. A change of it is a move. */
  path: string
  /** With its `#`, or empty. */
  hash: string
  /** The rest of the address, such as its search. A change of this alone is no move: nothing scrolls and no focus moves. */
  rest?: string
}

interface LandingOptions {
  /** The box the pages scroll in. */
  scroller: HTMLElement
  /** What takes the focus on a page opened at its top. It is asked for each time, after the page changed. */
  title: () => HTMLElement | null
  /** What takes the focus on a move `within` a page, or into one, asked as `title` is. It gives what has the focus already to leave it there; the title by default. */
  within?: () => HTMLElement | null
  /** What a move from `left` to `path` is, asked once the new page is on the document; `page` by default. */
  moveOf?: (path: string, left: string) => Move
}

/**
 * `page` opens at its top with focus on the title. `up` does too, and the link
 * to the page just left takes the focus once it shows. `pane` changes one pane
 * of a page that stays, so the scroll and the focus stay too. `within` opens
 * something else in a page that stays and whose parts scroll by themselves:
 * nothing scrolls, on the way back too, and the focus goes to `within`. `into`
 * opens such a page from another one, as `page` does, with the focus on `within`.
 */
type Move = 'page' | 'up' | 'pane' | 'within' | 'into'

interface Landing {
  /** Lands on the page now showing. The same key twice does nothing, so it can be called on every render. */
  arrive: (place: Place) => void
  /** Says that a move starts, and what was pressed for it: `null` for a pick in ⌘K. A link with `aria-keyshortcuts`, such as Next, hands the focus to its twin on the page that opens, so it can be pressed again. */
  leave: (from: HTMLElement | null) => void
  stop: () => void
}

/** A control told by what it is, since the page that comes back is drawn afresh: its look-alikes are told apart by their order. */
interface Spot {
  is: string
  nth: number
}

interface Position {
  top: number
  focus: Spot | null
}

/** How long a landing waits for content that is still loading, in ms. */
const WAIT = 5000

/** Where each history entry was left. It outlives the frame, for the way back from a page outside it. */
const positions = new Map<string, Position>()

function createLanding({
  scroller,
  title,
  within = title,
  moveOf = () => 'page',
}: LandingOptions): Landing {
  let current: Place | undefined
  let pressedKeys: string | null = null
  let stopWaiting = () => {}
  let unmark = () => {}
  let stopSettling = () => {}

  function keep(change: Partial<Position>) {
    if (!current) return
    const last = positions.get(current.key) ?? { top: scroller.scrollTop, focus: null }
    positions.set(current.key, { ...last, ...change })
  }
  const onScroll = () => keep({ top: scroller.scrollTop })
  // A click too, since Safari doesn't focus the link or button it presses.
  const onFocus = ({ type, target }: Event) => {
    const control = target instanceof Element && target.closest<HTMLElement>(FOCUSABLE)
    if (control && scroller.contains(control)) keep({ focus: spotOf(scroller, control) })
    else if (type === 'focusin') keep({ focus: null })
  }
  scroller.addEventListener('scroll', onScroll, { passive: true })
  scroller.addEventListener('focusin', onFocus)
  scroller.addEventListener('click', onFocus, true)

  /** Tries now, and again as content arrives, until it works, the person does something or the wait is over. */
  function until(attempt: () => boolean) {
    if (attempt()) return
    const retry = () => {
      if (attempt()) stopWaiting()
    }
    const added = new MutationObserver(retry)
    added.observe(scroller, { childList: true, subtree: true })
    const grown = new ResizeObserver(retry)
    for (const child of scroller.children) grown.observe(child)
    const timer = setTimeout(() => stopWaiting(), WAIT)
    const acts = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const
    const acted = () => stopWaiting()
    for (const act of acts)
      window.addEventListener(act, acted, { capture: true, passive: true })
    stopWaiting = () => {
      added.disconnect()
      grown.disconnect()
      clearTimeout(timer)
      for (const act of acts) window.removeEventListener(act, acted, { capture: true })
      stopWaiting = () => {}
    }
  }

  function show(target: HTMLElement) {
    for (
      let box = scrollerOf(target);
      box && box !== scroller && scroller.contains(box);
      box = scrollerOf(box)
    )
      bringIntoView(box, target)
    bringIntoView(scroller, target)
  }

  /** Shows the target, and once more before the first paint: a part that measures itself as it mounts, such as a pane that folds on a phone, moves what is around it after the page landed. */
  function showSettled(target: HTMLElement) {
    show(target)
    const measured = new ResizeObserver(() => {
      stopSettling()
      show(target)
    })
    measured.observe(target)
    stopSettling = () => {
      measured.disconnect()
      stopSettling = () => {}
    }
  }

  function landOn(hash: string) {
    const target = elementOf(scroller, hash)
    if (!target) return false
    showSettled(target)
    unmark = mark(target)
    focusOn(scroller, () => (target.isConnected ? controlOf(target) : title()))
    return true
  }

  function landOnLink(path: string) {
    const link = linkTo(scroller, path)
    if (!link) return false
    show(link)
    focusOn(scroller, () => (link.isConnected ? link : title()))
    return true
  }

  function landOnTwin(keys: string) {
    const twin = () => withKeys(scroller, keys)
    if (!twin()) return false
    focusOn(scroller, () => twin() ?? title())
    return true
  }

  function putBack({ top, focus }: Position) {
    scroller.scrollTop = top
    const left = focus && atSpot(scroller, focus)
    if (left) focusOn(scroller, () => (left.isConnected ? left : title()))
    return (
      Math.abs(scroller.scrollTop - top) < 2 && (focus === null || left !== undefined)
    )
  }

  return {
    leave(from) {
      // Safari doesn't focus the link it presses.
      if (from && !from.contains(document.activeElement))
        from.focus({ preventScroll: true })
      pressedKeys = from?.getAttribute('aria-keyshortcuts') ?? null
    },
    arrive(place) {
      const last = current
      if (last?.key === place.key) return
      const keys = pressedKeys
      pressedKeys = null
      current = place
      const samePage = last?.path === place.path
      const searched = samePage && (last.rest ?? '') !== (place.rest ?? '')
      if (searched && (place.hash === '' || place.hash === last.hash)) {
        const here = positions.get(last.key)
        keep(here ?? {})
        // A router may have scrolled to the top by itself, whose event is still to come.
        if (here) scroller.scrollTop = here.top
        return
      }
      stopWaiting()
      stopSettling()
      unmark()
      const move = last && moveOf(place.path, last.path)
      if (move === 'within') {
        const land = () => landOn(place.hash)
        if (place.hash && land()) return
        focusOn(scroller, within)
        if (place.hash) until(land)
        return
      }
      const left = positions.get(place.key)
      if (left) {
        focusOn(scroller, title)
        until(() => putBack(left))
        return
      }
      // The first page of a visit leaves the focus alone, as the browser does.
      if (last && move !== 'pane' && !(samePage && place.hash)) scroller.scrollTop = 0
      const land = () => {
        if (place.hash) return landOn(place.hash)
        if (keys !== null && landOnTwin(keys)) return true
        return move === 'up' && landOnLink(last!.path)
      }
      // Before the title, so a step that stayed on the page keeps the focus it has.
      if (land()) return
      if (move === 'pane') keepFocusOn(title)
      else if (last) focusOn(scroller, move === 'into' ? within : title)
      if (place.hash || keys !== null || move === 'up') until(land)
    },
    stop() {
      stopWaiting()
      stopSettling()
      unmark()
      scroller.removeEventListener('scroll', onScroll)
      scroller.removeEventListener('focusin', onFocus)
      scroller.removeEventListener('click', onFocus, true)
    },
  }
}

/** Names an element for a hash where an `id` could repeat on the page, such as a chat's message. */
const hashAttribute = 'data-hash'

const FOCUSABLE =
  'a[href], button, input, textarea, select, summary, [role=combobox], [contenteditable=true], [tabindex]:not([tabindex="-1"])'

function isOf(control: HTMLElement) {
  const name = control.getAttribute('aria-label') ?? control.textContent.trim()
  return [
    control.tagName,
    control.getAttribute('href'),
    control.getAttribute('name'),
    name,
  ].join('|')
}

function lookAlikes(scroller: HTMLElement, is: string) {
  return [...scroller.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (each) => isOf(each) === is,
  )
}

function spotOf(scroller: HTMLElement, control: HTMLElement): Spot {
  const is = isOf(control)
  return { is, nth: lookAlikes(scroller, is).indexOf(control) }
}

function atSpot(scroller: HTMLElement, { is, nth }: Spot) {
  const found = lookAlikes(scroller, is)[nth]
  return found && usable(found) ? found : undefined
}

/** The element the hash names, where it shows in the page. */
function elementOf(scroller: HTMLElement, hash: string) {
  let id = hash.slice(1)
  try {
    id = decodeURIComponent(id)
  } catch {
    // A stray `%` is part of the name.
  }
  const element =
    document.getElementById(id) ??
    scroller.querySelector<HTMLElement>(`[${hashAttribute}="${CSS.escape(id)}"]`)
  return element && scroller.contains(element) && usable(element) ? element : null
}

/** The first link in the page to a path, whatever its search and hash. */
function linkTo(scroller: HTMLElement, path: string) {
  const bare = (address: string) => address.replace(/\/$/, '')
  return [...scroller.querySelectorAll<HTMLAnchorElement>('a[href]')].find(
    (link) =>
      link.origin === window.location.origin &&
      bare(link.pathname) === bare(path) &&
      usable(link),
  )
}

/** The control in the page with this `aria-keyshortcuts`. */
function withKeys(scroller: HTMLElement, keys: string) {
  return [...scroller.querySelectorAll<HTMLElement>('[aria-keyshortcuts]')].find(
    (each) => each.getAttribute('aria-keyshortcuts') === keys && usable(each),
  )
}

/** What takes the focus for a target: itself where it can, or its first control, or itself made to where it holds none. */
function controlOf(target: HTMLElement) {
  if (target.tabIndex >= 0) return target
  const control = controlIn(target)
  if (!control) target.tabIndex = -1
  return control ?? target
}

/** Focuses what `find` gives. A dialog that is still closing, such as ⌘K, hands the focus over once it lets go. */
function focusOn(scroller: HTMLElement, find: () => HTMLElement | null) {
  const dialog = document.activeElement?.closest(
    'dialog, [role=dialog], [role=alertdialog]',
  )
  if (!dialog || dialog.contains(scroller)) find()?.focus({ preventScroll: true })
  keepFocusOn(find)
}

/** Marks the target `data-landed` until the focus leaves it, for a style of your own. Returns what takes the mark off. */
function mark(target: HTMLElement) {
  const onLeave = ({ target: from, relatedTarget: to }: FocusEvent) => {
    // The window lost the focus, and gives it back to the same control.
    if (from === document.activeElement) return
    if (!(to instanceof Node && target.contains(to))) unmark()
  }
  const unmark = () => {
    target.removeAttribute('data-landed')
    target.removeEventListener('focusout', onLeave)
  }
  target.setAttribute('data-landed', '')
  target.addEventListener('focusout', onLeave)
  return unmark
}

/** Scrolls `scroller` alone until `target` shows clear of a header over it: its start, where it is taller than there is room for. */
function bringIntoView(scroller: HTMLElement, target: HTMLElement) {
  const box = target.getBoundingClientRect()
  const around = scroller.getBoundingClientRect()
  const top = around.top + (parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0)
  if (box.top < top) scroller.scrollTop += box.top - top
  else if (box.bottom > around.bottom)
    scroller.scrollTop += Math.min(box.bottom - around.bottom, box.top - top)
}

export { createLanding, hashAttribute }
export type { Landing, LandingOptions, Move, Place }
