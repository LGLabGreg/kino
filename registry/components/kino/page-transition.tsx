'use client'

import {
  type ReactNode,
  Suspense,
  useEffect,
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
  return (document as { activeViewTransition?: { skipTransition: () => void } | null })
    .activeViewTransition
}

/**
 * The browser never finds what a view transition is moving under the pointer:
 * a press on it goes to an ancestor that isn't moving, often `<html>`. So a
 * press ends the move, which puts the page back under the pointer, and the
 * click it ends in is sent again to what it would have hit.
 */
function landPresses() {
  let press: { x: number; y: number } | null = null
  const pressed = (event: PointerEvent) => {
    press = null
    const move = playingMove()
    if (!move || !event.isPrimary || event.button !== 0) return
    move.skipTransition()
    press = { x: event.clientX, y: event.clientY }
  }
  const clicked = (event: MouseEvent) => {
    const from = press
    press = null
    // A click from the keyboard or from code already names its element.
    if (!from || event.detail === 0 || !(event.target instanceof Element)) return
    const end = document.elementFromPoint(event.clientX, event.clientY)
    // As the browser does for a press let go on another element: what holds both ends.
    let target = document.elementFromPoint(from.x, from.y)
    while (target && !target.contains(end)) target = target.parentElement
    if (!target || target === event.target || !event.target.contains(target)) return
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

/**
 * A page left while scrolled down starts above the screen and the next one
 * opens at its top, so the browser would fly the next one in over that
 * distance. Each fades in its own place instead.
 */
function holdPlaces({ group, old }: ViewTransitionInstance) {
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
    <ViewTransition
      name={name}
      share='page-transition-page'
      default='none'
      onShare={holdPlaces}
    >
      {children}
    </ViewTransition>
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

export { PageTransition, PageTransitionReveal, PageTransitionShared, placesOf }
