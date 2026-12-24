'use client'

import {
  type FooterBaseProps,
  footerColumnClassName,
  type FooterGroup,
  FooterGroups,
  type FooterHeading,
  FooterLegal,
  FooterSocial,
  FooterStatusLink,
} from '@/registry/lib/footer-parts'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/*
 * A marketing site's footer as a directory: the logo, a line about the
 * product, its status and its social links at the start, every group of links under its
 * heading beside them, and the legal line at the foot, with the theme
 * switch. In a phone's column the groups sit two to a
 * row under the logo.
 *
 *   <Footer
 *     logo={<a href='/' aria-label='Kino, home'><Logo /></a>}
 *     description='Plan the cycle. Ship it on time.'
 *     groups={[{ label: 'Product', links: [{ label: 'Cycles', href: '/cycles' }] }]}
 *     copyright='© 2026 Kino Labs, Inc.'
 *   />
 */

// On a wide footer the logo's column and each group's are the same width: the groups sit
// across the rest of the footer's columns.
const EQUAL_COLUMNS = {
  2: '@5xl/footer:grid-cols-3',
  3: '@5xl/footer:grid-cols-4',
  4: '@5xl/footer:grid-cols-5',
  5: '@5xl/footer:grid-cols-6',
} as const

const GROUPS_SPAN = {
  2: '@5xl/footer:col-span-2',
  3: '@5xl/footer:col-span-3',
  4: '@5xl/footer:col-span-4',
  5: '@5xl/footer:col-span-5',
} as const

interface FooterProps extends FooterBaseProps {
  groups: FooterGroup[]
  /** A line or two about the product, under the logo. */
  description?: ReactNode
  /** The groups' headings' level: `h2` under the page's sections. */
  heading?: FooterHeading
}

function Footer({
  logo,
  description,
  groups,
  copyright,
  legal,
  social,
  status,
  themeSwitcher = true,
  heading,
  label,
  className,
  ...props
}: FooterProps) {
  return (
    <footer
      data-slot='footer'
      className={cn('@container/footer w-full min-w-0 border-t border-line', className)}
      {...props}
    >
      <div
        className={cn(
          footerColumnClassName,
          'flex flex-col gap-12 pt-14 pb-8 @3xl/footer:pt-16',
        )}
      >
        <div
          className={cn(
            'grid min-w-0 gap-10 @3xl/footer:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] @3xl/footer:gap-12 @5xl/footer:gap-x-16',
            EQUAL_COLUMNS[
              Math.min(Math.max(groups.length, 2), 5) as keyof typeof EQUAL_COLUMNS
            ],
          )}
        >
          <div className='flex min-w-0 flex-col items-start gap-4'>
            <div className='flex shrink-0 items-center'>{logo}</div>
            {description ? (
              <p className='text-muted-foreground max-w-xs text-sm text-pretty'>
                <bdi>{description}</bdi>
              </p>
            ) : null}
            {status ? <FooterStatusLink status={status} /> : null}
            {social?.length ? <FooterSocial social={social} className='mt-1' /> : null}
          </div>
          <FooterGroups
            groups={groups}
            heading={heading}
            label={label}
            className={
              GROUPS_SPAN[
                Math.min(Math.max(groups.length, 2), 5) as keyof typeof GROUPS_SPAN
              ]
            }
          />
        </div>
        <FooterLegal
          className='border-t border-line pt-6'
          copyright={copyright}
          legal={legal}
          themeSwitcher={themeSwitcher}
        />
      </div>
    </footer>
  )
}

export { Footer, type FooterProps }
