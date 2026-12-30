'use client'

import {
  type CSSProperties,
  type ReactNode,
  Suspense,
  useEffect,
  useLayoutEffect,
  ViewTransition,
  type ViewTransitionInstance,
} from 'react'

/*
 * Pages that crossfade in place as a person moves between them, a picture that
 * travels to its place on the next page, and loaded content that crossfades
 * with its placeholder. Each part is React's `ViewTransition` with Kino's
 * classes, which the item's CSS times on the motion roles. They move only in
 * a navigation React runs as a transition, as Next.js's and React Router's
 * links and `startTransition` do, and in a Suspense reveal. The browser draws
 * the move over the whole page, reading the feel and the motion preference on
 * `<html>`, so a `data-feel` on an element inside doesn't re-time it. A press
 * while a move plays ends the move and lands on the page that has arrived.
 */

/** The move that is playing, in browsers that say so; TypeScript 5's DOM types don't know it. */
function playingMove() {
  return (
    document as {
      activeViewTransition?: { ready: Promise<void>; skipTransition: () => void } | null
    }
  ).activeViewTransition
}

/** A press that ends a move, and the wait for that end while there is one. */
interface Press {
  x: number
  y: number
  ending?: Promise<void>
}

/** The last one, until its click. Kept here, since the move's end swaps the page and its listeners with it. */
let press: Press | null = null

function pressed(event: PointerEvent) {
  press = null
  const move = playingMove()
  if (!move || !event.isPrimary || event.button !== 0) return
  const from: Press = { x: event.clientX, y: event.clientY }
  // Ended before it is ready, a move is an error to React, so it ends as it starts.
  from.ending = move.ready.then(
    () => {
      move.skipTransition()
      delete from.ending
    },
    () => {
      delete from.ending
    },
  )
  press = from
}

function clicked(event: MouseEvent) {
  const from = press
  press = null
  // A click from the keyboard or from code already names its element.
  if (!from || event.detail === 0 || !(event.target instanceof Element)) return
  if (!from.ending) return land(event, from)
  // Let go before the move could end: the click waits for it.
  event.preventDefault()
  event.stopImmediatePropagation()
  void from.ending.then(() => land(event, from, true))
}

/** Sends a click again to what it would have hit, unless it did hit it: one that was `held` has hit nothing yet. */
function land(event: MouseEvent, from: Press, held = false) {
  const hit = event.target as Element
  const end = document.elementFromPoint(event.clientX, event.clientY)
  // As the browser does for a press let go on another element: what holds both ends.
  let target = document.elementFromPoint(from.x, from.y)
  while (target && !target.contains(end)) target = target.parentElement
  if (!target || (!held && (target === hit || !hit.contains(target)))) return
  event.preventDefault()
  event.stopImmediatePropagation()
  // The press gave its focus to the page too: it goes to the nearest element that takes it.
  let at: Element | null = target
  while (at && at !== document.activeElement) {
    if (at instanceof HTMLElement) at.focus({ preventScroll: true })
    if (at !== document.activeElement) at = at.parentElement
  }
  target.dispatchEvent(new MouseEvent('click', event))
}

/**
 * The browser never finds what a view transition is moving under the pointer:
 * a press on it goes to an ancestor that isn't moving, often `<html>`. So a
 * press ends the move, which puts the page back under the pointer, and the
 * click it ends in is sent again to what it would have hit.
 */
function landPresses() {
  document.addEventListener('pointerdown', pressed, true)
  document.addEventListener('click', clicked, true)
  return () => {
    document.removeEventListener('pointerdown', pressed, true)
    document.removeEventListener('click', clicked, true)
  }
}

let parts = 0
let stopLanding = () => {}

/** One pair of listeners for the page, while any part is on it. */
function useLandPresses() {
  useEffect(() => {
    if (parts++ === 0) stopLanding = landPresses()
    return () => {
      if (--parts === 0) stopLanding()
    }
  }, [])
}

/** A page's box in the browser's drawing of a move: its size, and its place as a matrix about its centre. */
interface PageBox {
  width: number
  height: number
  matrix: Pick<DOMMatrix, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'>
}

const cornerOf = ({ width, height, matrix: { a, b, c, d, e, f } }: PageBox) => ({
  x: e + (width - a * width - c * height) / 2,
  y: f + (height - b * width - d * height) / 2,
})

/** The transforms that keep two pages in their own places as they crossfade: `start` puts the box where it ends, and `held` puts the page leaving back where it was. */
function placesOf(left: PageBox, next: PageBox) {
  const { a, b, c, d, e, f } = left.matrix
  const from = cornerOf(left)
  const to = cornerOf(next)
  const x = from.x - to.x
  const y = from.y - to.y
  // The page leaving is drawn inside the box, so it moves in the box's own scale.
  const area = a * d - b * c
  return {
    start: `matrix(${a}, ${b}, ${c}, ${d}, ${e - x}, ${f - y})`,
    held: `translate(${(d * x - c * y) / area}px, ${(a * y - b * x) / area}px)`,
  }
}

/** React drops a size from the keyframes when both pages share it, which no longer counts then, and a transform of `none`. */
const boxOf = ({
  width = 0,
  height = 0,
  transform = 'none',
}: ComputedKeyframe): PageBox => ({
  width: parseFloat(String(width)),
  height: parseFloat(String(height)),
  matrix: new DOMMatrix(String(transform)),
})

/** The part of the page's own box, from its top left corner, that `edges` leaves in view, in the box's own pixels. */
function shownIn(
  page: Pick<DOMRect, 'top' | 'left' | 'width'>,
  edges: { top: number; right: number; bottom: number; left: number },
  width: number,
) {
  // Inside a scaled frame, such as a preview, the box is drawn smaller than it is.
  const scale = page.width / width || 1
  const x = [edges.left, edges.right].map((edge) => (edge - page.left) / scale)
  const y = [edges.top, edges.bottom].map((edge) => (edge - page.top) / scale)
  return `polygon(${x[0]}px ${y[0]}px, ${x[1]}px ${y[0]}px, ${x[1]}px ${y[1]}px, ${x[0]}px ${y[1]}px)`
}

/** What the scrollers around the page leave of it in view. A scroller's `scroll-padding-top` says how much a sticky header covers, never more than sits above the page when it is at its top. */
function edgesAround(page: Element) {
  const root = document.documentElement
  const at = page.getBoundingClientRect()
  const edges = { top: 0, right: innerWidth, bottom: innerHeight, left: 0 }
  for (let around = page.parentElement; around; around = around.parentElement) {
    const style = getComputedStyle(around)
    if (around !== root && (style.overflowX === 'visible' || around === document.body))
      continue
    const box =
      around === root
        ? { top: 0, right: innerWidth, bottom: innerHeight, left: 0 }
        : around.getBoundingClientRect()
    const above = at.top - box.top + around.scrollTop
    const covered = Math.min(parseFloat(style.scrollPaddingTop) || 0, Math.max(above, 0))
    edges.top = Math.max(edges.top, box.top + covered)
    edges.right = Math.min(edges.right, box.right)
    edges.bottom = Math.min(edges.bottom, box.bottom)
    edges.left = Math.max(edges.left, box.left)
  }
  return edges
}

/**
 * The browser draws the move over everything, so a page longer than its
 * scroller would show over the header it scrolls under and past the frame
 * around it. It stays inside what the scrollers show of it instead.
 */
function keepInside({ group }: Pick<ViewTransitionInstance, 'group'>, name: string) {
  // React tells the page that left, whose own refs are empty by now, so the page that arrived is found by its name.
  const page = document.querySelector(
    `[data-page-transition="${CSS.escape(name)}"]`,
  )?.nextElementSibling
  if (!(page instanceof HTMLElement)) return
  const clipPath = shownIn(
    page.getBoundingClientRect(),
    edgesAround(page),
    page.offsetWidth,
  )
  group.animate({ clipPath: [clipPath, clipPath] }, { fill: 'forwards' })
}

/**
 * A page left while scrolled down starts above the screen and the next one
 * opens at its top, so the browser would fly the next one in over that
 * distance. Each fades in its own place instead.
 */
function holdPlaces({ group, old }: Pick<ViewTransitionInstance, 'group' | 'old'>) {
  for (const { effect } of group.getAnimations()) {
    if (!(effect instanceof KeyframeEffect)) continue
    const [from, to] = effect.getKeyframes()
    if (!from || !to || !(from.transform || to.transform)) continue
    const { start, held } = placesOf(boxOf(from), boxOf(to))
    effect.setKeyframes([{ ...from, transform: start }, to])
    old.animate({ transform: [held, held] }, { fill: 'forwards' })
  }
}

/**
 * The browser draws the move over everything, an open dialog included. A page
 * that arrives with one open is there at once, so only the dialog moves.
 */
function yieldToDialog(name: string) {
  const page = document.querySelector(`[data-page-transition="${CSS.escape(name)}"]`)
  const open = document.querySelectorAll('[aria-modal="true"][data-open]')
  // A page inside a dialog of its own crossfades there.
  if (!page || ![...open].some((dialog) => !dialog.contains(page))) return false
  playingMove()?.skipTransition()
  return true
}

/**
 * A page: it crossfades with the next one in the same place, and its box
 * takes the next one's size. One `PageTransition` stands where the pages
 * change; a second one on the same screen takes a `name` of its own.
 */
function PageTransition({
  name = 'page',
  children,
}: {
  /** The pair's name, unique on the page. */
  name?: string
  children: ReactNode
}) {
  useLandPresses()
  // One name for the page leaving and the page arriving pairs them in one box,
  // so they crossfade without the dip two boxes fading apart would show.
  return (
    <>
      {/* React gives the move no element, so this one, which takes no room, says where the page is. */}
      <span data-page-transition={name} hidden />
      <ViewTransition
        name={name}
        share='page-transition-page'
        default='none'
        onShare={(move) => {
          if (yieldToDialog(name)) return
          holdPlaces(move)
          keepInside(move, name)
        }}
      >
        {children}
      </ViewTransition>
    </>
  )
}

/** The types a router gives a move so that a `PageTransitionRouted` crossfades in it. */
const pageTransitionTypes = ['page-transition']

/** One part of the browser's drawing of the move that is playing, as React would hand it over. */
function drawingOf(part: 'group' | 'old', name: string) {
  const root = document.documentElement
  const pseudoElement = `::view-transition-${part}(${name})`
  return {
    animate: (
      frames: Parameters<Element['animate']>[0],
      options: KeyframeAnimationOptions,
    ) => root.animate(frames, { ...options, pseudoElement }),
    getAnimations: () =>
      root
        .getAnimations({ subtree: true })
        .filter(
          ({ effect }) =>
            effect instanceof KeyframeEffect && effect.pseudoElement === pseudoElement,
        ),
  } as ViewTransitionInstance['group']
}

/**
 * A page in an app whose router draws the move itself and renders the next
 * page outside a React transition, as TanStack Router does, where
 * `PageTransition` would never move. Give the router's `viewTransition` the
 * types in `pageTransitionTypes`, and `page` a value of its own for each page.
 */
function PageTransitionRouted({
  name = 'page',
  page,
  children,
}: {
  /** Unique on the page. */
  name?: string
  page: string
  children: ReactNode
}) {
  useLandPresses()
  useLayoutEffect(() => {
    playingMove()?.ready.then(
      () => {
        const group = drawingOf('group', name)
        holdPlaces({ group, old: drawingOf('old', name) })
        keepInside({ group }, name)
      },
      () => {},
    )
  }, [name, page])
  return (
    <>
      <span data-page-transition={name} hidden />
      {/* The item's CSS names it, only while such a move plays. */}
      <div
        data-page-transition-routed=''
        style={{ '--page-transition-name': name } as CSSProperties}
        className='flex min-w-0 flex-1 flex-col'
      >
        {children}
      </div>
    </>
  )
}

/**
 * Something two pages show, such as a product's picture: it travels from its
 * place on one page to its place on the next, and crossfades on the way.
 */
function PageTransitionShared({
  name,
  children,
}: {
  /** One name for the pair, unique on the page, such as `product-42`. */
  name: string
  children: ReactNode
}) {
  useLandPresses()
  return (
    <ViewTransition name={name} share='page-transition-morph' default='none'>
      {children}
    </ViewTransition>
  )
}

/**
 * Content that loads: `fallback` shows until it is ready, then crossfades
 * with it in the same place, as a page does.
 */
function PageTransitionReveal({
  fallback,
  children,
}: {
  fallback: ReactNode
  children: ReactNode
}) {
  useLandPresses()
  // One boundary that updates, around the Suspense: a fallback that exits while
  // its content enters crashes iOS Safari 26.1 (react#35336). The inner one
  // keeps a transition inside the content, such as a filter, from reaching it.
  return (
    <ViewTransition update='page-transition-page' default='none'>
      <Suspense fallback={fallback}>
        <ViewTransition default='none'>{children}</ViewTransition>
      </Suspense>
    </ViewTransition>
  )
}

export {
  PageTransition,
  PageTransitionReveal,
  PageTransitionRouted,
  PageTransitionShared,
  pageTransitionTypes,
  placesOf,
  shownIn,
}
