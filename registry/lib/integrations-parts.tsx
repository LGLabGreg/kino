'use client'

import { iconTileShapeClassName } from '@/registry/components/kino/icon-tile'
import { type MarkPicture, MaskedMark } from '@/registry/lib/masked-mark'
import type { SectionHeadingLevel } from '@/registry/lib/section-heading'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/*
 * What the Integrations blocks share: a tool your product works with, its
 * mark on a tile, and the section they stand in.
 */

/** A tool your product works with. */
interface Integration {
  /** Tells the tools apart. */
  value: string
  name: string
  /** What it does with your product, in a line: searched with its name. */
  description: string
  /** Its mark: a square picture, drawn in the text colour through its shape. */
  logo: MarkPicture
  /** Its page: how to set it up. */
  href: string
}

/** What every Integrations block takes, its tools aside. */
interface IntegrationsSectionProps {
  title: ReactNode
  /** A few words above the title that name the topic. */
  eyebrow?: ReactNode
  description?: ReactNode
  /** The title's level: `h2` under the page's `h1`. */
  heading?: SectionHeadingLevel
}

/** The section every arrangement stands in, laid out by its own width. */
const integrationsSectionClassName =
  '@container/integrations relative isolate flex w-full min-w-0 flex-col overflow-x-clip bg-background'

/** A tool's mark on its tile, as an app's icon sits: the card's and the hub's. */
function IntegrationTile({
  logo,
  label,
  className,
}: {
  logo: MarkPicture
  label?: string
  className?: string
}) {
  return (
    <span
      data-slot='integration-tile'
      className={cn(
        // A logo needs the card's own surface to sit on; its corner is an Icon tile's.
        'bg-card text-foreground grid shrink-0 place-items-center border shadow-xs [--icon-tile-size:2.5rem]',
        iconTileShapeClassName,
        className,
      )}
    >
      <MaskedMark picture={logo} label={label} className='h-1/2' />
    </span>
  )
}

export {
  type Integration,
  integrationsSectionClassName,
  type IntegrationsSectionProps,
  IntegrationTile,
}
