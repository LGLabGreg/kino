'use client'

import { useId } from 'react'

import { cn } from '@/lib/utils'

/** Kino's mark, in the colour of the text around it: the demo logo of the blocks and screens that show one. */
function KinoMark({ className }: { className?: string }) {
  const id = useId()
  return (
    <svg viewBox='0 0 84.6 90' aria-hidden className={cn('shrink-0', className)}>
      <mask id={id}>
        <g fill='none' strokeWidth='18' strokeLinecap='round' strokeLinejoin='round'>
          <path
            d='M75.6 9 L39.6 45 L75.6 81'
            className='stroke-[#727272] dark:stroke-[#4d4d4d]'
          />
          <path
            d='M60.3 9 L24.3 45 L60.3 81'
            className='stroke-[#bcbcbc] dark:stroke-[#959595]'
          />
          <path d='M45 9 L9 45 L45 81' stroke='white' />
        </g>
      </mask>
      <rect width='84.6' height='90' fill='currentColor' mask={`url(#${id})`} />
    </svg>
  )
}

export { KinoMark }
