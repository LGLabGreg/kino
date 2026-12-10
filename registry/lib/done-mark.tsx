'use client'

import { CheckboxMark } from '@/registry/components/kino/checkbox'
import { IconTile } from '@/registry/components/kino/icon-tile'
import { useEffect, useRef } from 'react'

/**
 * A success tile with a tick, for a task done, such as a payment or a
 * booking. `on-arrival` draws the tick once the surface it sits on has come
 * in, an `enter` later; `drawn` shows it drawn, for a surface there on load.
 */
function DoneMark({ draw }: { draw: 'on-arrival' | 'drawn' }) {
  const tick = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    tick.current?.setAttribute('data-checked', '')
  }, [])
  return (
    <IconTile
      ref={tick}
      size='lg'
      tone='success'
      data-checked={draw === 'drawn' ? '' : undefined}
      className='group/checkbox [--checkbox-delay:var(--motion-enter-duration)]'
    >
      <CheckboxMark className='size-5' />
    </IconTile>
  )
}

export { DoneMark }
