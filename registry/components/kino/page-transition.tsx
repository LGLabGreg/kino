'use client'

import { type ReactNode, Suspense, ViewTransition } from 'react'

/*
 * Pages that crossfade in place as a person moves between them, a picture that
 * travels to its place on the next page, and loaded content that crossfades
 * with its placeholder. Each part is React's `ViewTransition` with Kino's
 * classes, which the item's CSS times on the motion roles. They move only in
 * a navigation React runs as a transition, as Next.js's and React Router's
 * links and `startTransition` do, and in a Suspense reveal. The browser draws
 * the move over the whole page, reading the feel and the motion preference on
 * `<html>`, so a `data-feel` on an element inside doesn't re-time it.
 */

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
  // One name for the page leaving and the page arriving pairs them in one box,
  // so they crossfade without the dip two boxes fading apart would show.
  return (
    <ViewTransition name={name} share='page-transition-page' default='none'>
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

export { PageTransition, PageTransitionReveal, PageTransitionShared }
