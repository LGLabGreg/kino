import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/*
 * The heading over a section of a landing page, as the Pricing and the
 * Features blocks share it: a small line that names the topic, the title,
 * one sentence under it, and whatever the section puts below, such as a
 * switch or a link.
 */

/** The levels a section's title takes: `h2` under the page's `h1`, unless the section is the page. */
type SectionHeadingLevel = 'h1' | 'h2' | 'h3'

/** The levels a view's title takes, such as a settings block's: `h2`, or `h1` when it is the page. */
type ViewHeading = 'h1' | 'h2'

/** The level of the headings inside a section or a view, one under its title. */
const HEADING_BELOW = { h1: 'h2', h2: 'h3', h3: 'h4' } as const

function SectionHeading({
  id,
  eyebrow,
  title,
  description,
  heading = 'h2',
  align = 'center',
  className,
  titleClassName,
  children,
}: {
  /** The title's id, for the section's `aria-labelledby`. */
  id: string
  /** A few words above the title that name the topic, such as Planning. */
  eyebrow?: ReactNode
  title: ReactNode
  description?: ReactNode
  heading?: SectionHeadingLevel
  align?: 'center' | 'start'
  className?: string
  /** Sizes of the title's own, where a section speaks louder, as a Call to action's close does. */
  titleClassName?: string
  /** Below the words: a switch, or a link to more. */
  children?: ReactNode
}) {
  const Title = heading
  return (
    <header
      data-slot='section-heading'
      className={cn(
        'flex min-w-0 flex-col gap-3',
        align === 'center' ? 'items-center text-center' : 'items-start',
        className,
      )}
    >
      <div
        className={cn(
          'flex min-w-0 flex-col gap-2',
          align === 'center' ? 'items-center' : 'items-start',
        )}
      >
        {eyebrow ? (
          <p className={eyebrowClassName}>
            <bdi>{eyebrow}</bdi>
          </p>
        ) : null}
        <Title
          id={id}
          className={cn(
            'text-3xl font-medium tracking-tight text-balance @3xl:text-4xl',
            titleClassName,
          )}
        >
          {/* Its own direction, so its words read the same way round right to left. */}
          <bdi>{title}</bdi>
        </Title>
        {description ? (
          <p className='text-muted-foreground max-w-prose text-pretty'>
            <bdi>{description}</bdi>
          </p>
        ) : null}
      </div>
      {children}
    </header>
  )
}

/** The few words above a title that name its topic, small and spaced in capitals. */
const eyebrowClassName =
  'text-muted-foreground text-xs font-medium tracking-wider uppercase'

export { eyebrowClassName, HEADING_BELOW, SectionHeading }
export type { SectionHeadingLevel, ViewHeading }
