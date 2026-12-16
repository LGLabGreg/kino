'use client'

import { CheckboxMark } from '@/registry/components/kino/checkbox'
import { IconTile } from '@/registry/components/kino/icon-tile'
import { type ComponentProps, useEffect, useRef } from 'react'

import { cn } from '@/lib/utils'

/**
 * A success tile with a tick, for a task done, such as a payment or a
 * booking. `on-arrival` draws the tick once the surface it sits on has come
 * in, an `enter` later; `drawn` shows it drawn, for a surface there on load.
 */
function DoneMark({ draw }: { draw: 'on-arrival' | 'drawn' }) {
  return (
    <IconTile size='lg' tone='success'>
      <DoneTick
        drawn={draw === 'drawn'}
        className='size-5 [--checkbox-delay:var(--motion-enter-duration)]'
      />
    </IconTile>
  )
}

/**
 * The Checkbox's tick, drawn along its stroke once it is on the page, after
 * `--checkbox-delay`; `drawn` shows it drawn at once. Sized by `className`.
 */
function DoneTick({
  drawn = false,
  className,
  ...props
}: Omit<ComponentProps<'span'>, 'children' | 'ref'> & { drawn?: boolean }) {
  const tick = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    tick.current?.setAttribute('data-checked', '')
  }, [])
  return (
    <span
      {...props}
      ref={tick}
      aria-hidden
      data-checked={drawn ? '' : undefined}
      className={cn('group/checkbox flex', className)}
    >
      <CheckboxMark className='size-full' />
    </span>
  )
}

export { DoneMark, DoneTick }
