'use client'

import { watchShown } from '@/registry/lib/hold'
import { liveRate } from '@/registry/lib/live'
import { reducesMotion, watchReducedMotion } from '@/registry/lib/reduce-motion'
import { type RefObject, useLayoutEffect, useMemo, useRef } from 'react'

/*
 * A 2D canvas that draws like the rest of the page: as large as its box at
 * the screen's pixel ratio, in the canvas's own `color` as the theme
 * changes, and on one page clock that asks for frames only while something
 * moves, the canvas is in view and the tab shows. Under reduced motion
 * nothing plays: the picture goes straight to where it would have ended.
 * The canvas is decoration (`aria-hidden`), so what it shows is named, and
 * worked, by the elements around it. It carries a transition of its own,
 * to hear its colour change, so any fade goes on an element around it.
 *
 *   const globe = useCanvas(ref, {
 *     step: (ms) => view.advance(ms),
 *     draw: ({ context, dpr }) => drawLand(context, dpr, view.now),
 *     land: () => view.finish(),
 *   })
 *   view.turnTo(place)
 *   globe.wake()
 */

/** A canvas sized to its box: a new object each time that size changes, so what is made to fit it can be kept by it. */
interface CanvasSurface {
  canvas: HTMLCanvasElement
  context: CanvasRenderingContext2D
  /** In the canvas's own pixels: its box times `dpr`. */
  width: number
  height: number
  /** The pixel ratio it draws at, from 1 to 2. */
  dpr: number
}

/** What an item draws. */
interface CanvasPainter {
  /** Draws the whole picture as it stands, over the last one, which it clears itself. */
  draw: (surface: CanvasSurface) => void
  /** Moves the picture on by `ms` of the page's time, before it is drawn. Returns whether it wants another frame. */
  step?: (ms: number, surface: CanvasSurface) => boolean
  /** Motion is reduced: puts everything where it would have ended. */
  land?: () => void
  /** The last frame is drawn and the clock sleeps. */
  rest?: () => void
}

interface BoundCanvas {
  /** Asks for frames until `step` says it is done; under reduced motion, lands at once. */
  wake: () => void
  /** Draws once, now, such as after the data changed while nothing moves. */
  draw: () => void
  /** The surface, or null before the canvas mounts. */
  surface: () => CanvasSurface | null
}

/** The pixel ratio a canvas draws at: the screen's, up to 2, past which nobody sees the difference and it costs over twice as much. */
function canvasDpr(): number {
  return Math.min(2, Math.max(1, window.devicePixelRatio || 1))
}

/** Calls `onChange` when the screen's pixel ratio changes: a browser zoom, or a move to another screen. */
function watchDpr(onChange: () => void): () => void {
  let query: MediaQueryList
  const changed = () => {
    query.removeEventListener('change', changed)
    listen()
    onChange()
  }
  // A query matches one ratio, so each change asks about the new one.
  const listen = () => {
    query = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
    query.addEventListener('change', changed)
  }
  listen()
  return () => query.removeEventListener('change', changed)
}

/* One page clock for every canvas. */

type Runner = (ms: number) => void

/** The longest step a frame takes, in ms: after a stall the picture carries on from where it was rather than jump. */
const LONGEST_FRAME = 40
/** What the first frame after a sleep takes, in ms: it can begin before the wake that asked for it, so there is nothing to measure from. */
const FIRST_FRAME = 1000 / 60

const runners = new Set<Runner>()
let frame = 0
/** When the last frame began, or null while the clock sleeps. */
let last: number | null = null

function requestTick() {
  if (frame === 0 && runners.size > 0) frame = requestAnimationFrame(tick)
}

function tick(now: number) {
  frame = 0
  const since = last === null ? FIRST_FRAME : Math.min(now - last, LONGEST_FRAME)
  const ms = since * liveRate()
  last = now
  // A copy, so one that stops and starts again in this frame waits for the next.
  for (const run of Array.from(runners)) if (runners.has(run)) run(ms)
  requestTick()
}

function startRunner(run: Runner) {
  if (runners.size === 0) last = null
  runners.add(run)
  requestTick()
}

function stopRunner(run: Runner) {
  runners.delete(run)
  if (runners.size > 0 || frame === 0) return
  cancelAnimationFrame(frame)
  frame = 0
}

/** Sizes, times and redraws `canvas` for `painter`, until `unbind`. In React, `useCanvas`. */
function bindCanvas(
  canvas: HTMLCanvasElement,
  painter: CanvasPainter,
): BoundCanvas & { unbind: () => void } {
  let surface: CanvasSurface | null = null
  /** `waiting` wants frames, but is out of view or in a hidden tab. */
  let state: 'asleep' | 'waiting' | 'running' = 'asleep'
  // Seen until told otherwise, so a move made as it mounts starts at once.
  let shown = true
  let reduced = reducesMotion(canvas)

  const draw = () => {
    if (surface) painter.draw(surface)
  }

  const sleep = () => {
    state = 'asleep'
    stopRunner(run)
  }

  /** Ends every move at once. */
  const land = () => {
    sleep()
    painter.land?.()
    draw()
    painter.rest?.()
  }

  const run: Runner = (ms) => {
    // The browser gave no context to draw on: nothing would be seen of the way there.
    if (!surface) return land()
    const more = painter.step?.(ms, surface) ?? false
    draw()
    if (more) return
    sleep()
    painter.rest?.()
  }

  const resume = () => {
    if (state !== 'waiting' || !shown) return
    state = 'running'
    startRunner(run)
  }

  const wake = () => {
    reduced = reducesMotion(canvas)
    if (reduced) return land()
    if (state === 'asleep') state = 'waiting'
    resume()
  }

  const size = () => {
    const dpr = canvasDpr()
    const width = Math.max(1, Math.round(canvas.clientWidth * dpr))
    const height = Math.max(1, Math.round(canvas.clientHeight * dpr))
    // A box that moves or animates without changing the device size keeps what it has.
    if (surface?.dpr === dpr && canvas.width === width && canvas.height === height) return
    const context = canvas.getContext('2d')
    // Setting a size clears the canvas, even to the size it has.
    canvas.width = width
    canvas.height = height
    surface = context && { canvas, context, width, height, dpr }
    draw()
  }

  canvas.setAttribute('aria-hidden', 'true')

  // A transition runs when the computed colour changes, whatever changed it: a class, a theme
  // around it, the system. `important`, since a theme switch often turns every transition off.
  const transition = canvas.style.getPropertyValue('transition')
  const priority = canvas.style.getPropertyPriority('transition')
  canvas.style.setProperty('transition', 'color 1ms step-start', 'important')
  const onColour = (event: TransitionEvent) => {
    if (event.propertyName === 'color' && state !== 'running') draw()
  }
  canvas.addEventListener('transitionrun', onColour)

  const onRestored = () => {
    surface = null
    size()
  }
  canvas.addEventListener('contextrestored', onRestored)

  const sizes = new ResizeObserver(size)
  sizes.observe(canvas)
  const unwatchDpr = watchDpr(size)
  const unwatchShown = watchShown(canvas, (now) => {
    shown = now
    if (shown) return resume()
    if (state !== 'running') return
    state = 'waiting'
    stopRunner(run)
  })
  const unwatchMotion = watchReducedMotion(() => {
    if (reducesMotion(canvas) === reduced) return
    wake()
  })
  size()

  return {
    wake,
    draw,
    surface: () => surface,
    unbind() {
      sleep()
      sizes.disconnect()
      unwatchDpr()
      unwatchShown()
      unwatchMotion()
      canvas.removeEventListener('transitionrun', onColour)
      canvas.removeEventListener('contextrestored', onRestored)
      canvas.style.setProperty('transition', transition, priority)
    },
  }
}

/** `bindCanvas` while the canvas is mounted, always with the last render's `painter`; it never draws for a render, so call `draw` or `wake` once what it shows has changed. */
function useCanvas(
  ref: RefObject<HTMLCanvasElement | null>,
  painter: CanvasPainter,
): BoundCanvas {
  const bound = useRef<BoundCanvas | null>(null)
  const painterNow = useRef(painter)

  useLayoutEffect(() => {
    painterNow.current = painter
  })

  // Before the first paint, which shows the picture: this one read of the box is for that.
  useLayoutEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const binding = bindCanvas(canvas, {
      draw: (surface) => painterNow.current.draw(surface),
      step: (ms, surface) => painterNow.current.step?.(ms, surface) ?? false,
      land: () => painterNow.current.land?.(),
      rest: () => painterNow.current.rest?.(),
    })
    bound.current = binding
    return () => {
      binding.unbind()
      bound.current = null
    }
  }, [ref])

  return useMemo(
    () => ({
      wake: () => bound.current?.wake(),
      draw: () => bound.current?.draw(),
      surface: () => bound.current?.surface() ?? null,
    }),
    [],
  )
}

const colours = new Map<string, number>()

/** A CSS colour as the 24 bits of a canvas pixel word, red in its low byte, for a picture written into image data. */
function rgbOf(colour: string): number {
  const known = colours.get(colour)
  if (known !== undefined) return known
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return 0
  context.fillStyle = colour
  context.fillRect(0, 0, 1, 1)
  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data
  const rgb = red | (green << 8) | (blue << 16)
  colours.set(colour, rgb)
  return rgb
}

export { bindCanvas, canvasDpr, rgbOf, useCanvas }
export type { BoundCanvas, CanvasPainter, CanvasSurface }
