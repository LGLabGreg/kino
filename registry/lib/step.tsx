import { IconTile } from '@/registry/components/kino/icon-tile'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import { choiceWipeClassName } from '@/registry/lib/choice'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/*
 * What a step's mark looks like by its status, shared by the Timeline and the
 * Stepper so a step reads the same in both: an Icon tile, soft when done,
 * solid primary when current, subtle while upcoming or skipped and soft
 * destructive on an error, never outlined, with a glyph that says the status
 * so it isn't told by colour alone. Each reads `data-status` on the step that
 * carries `group/step`, and waits `--step-wait` before it changes, so a mark
 * lights once the line reaching it has filled. Nothing changes size.
 */

type StepStatus = 'complete' | 'current' | 'upcoming' | 'error' | 'skipped'

/** What a step's status reads as, before its title; the current one is `aria-current='step'` instead. */
const stepStatusText: Partial<Record<StepStatus, string>> = {
  complete: 'Completed',
  upcoming: 'Upcoming',
  error: 'Error',
  skipped: 'Skipped',
}

/** Its colours move on `morph` after `--step-wait`; one that arrives grows into place on `enter` (`starting:` in the component). */
const stepMarkerTransition =
  '[transition:background-color_var(--motion-morph-duration)_var(--motion-morph-fade-easing)_var(--step-wait,0s),color_var(--motion-morph-duration)_var(--motion-morph-fade-easing)_var(--step-wait,0s),scale_var(--motion-enter-duration)_var(--motion-enter-easing)] motion-reduce:[transition-property:background-color,color]'

/** How a step's Icon tile looks by its status. */
const stepTileLook = {
  none: { tone: 'neutral', weight: 'soft' },
  complete: { tone: 'neutral', weight: 'soft' },
  current: { tone: 'primary', weight: 'solid' },
  upcoming: { tone: 'neutral', weight: 'subtle' },
  error: { tone: 'destructive', weight: 'soft' },
  skipped: { tone: 'neutral', weight: 'subtle' },
} as const satisfies Record<
  StepStatus | 'none',
  {
    tone: 'neutral' | 'primary' | 'destructive'
    weight: 'subtle' | 'soft' | 'solid'
  }
>

const glyphLayerClassName =
  'col-start-1 row-start-1 flex items-center justify-center transition-opacity duration-(--motion-morph-duration) ease-(--motion-morph-easing) [transition-delay:var(--step-wait,0s)]'

/** The Checkbox's tick, and the other glyphs drawn the same way. */
function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox='0 0 14 14'
      fill='none'
      stroke='currentColor'
      strokeWidth={2}
      strokeLinecap='round'
      strokeLinejoin='round'
      aria-hidden
      className='size-3.5 overflow-visible'
    >
      {children}
    </svg>
  )
}

/**
 * A step's mark by its status: `children` (a number, or a dot) while it is
 * current or upcoming, the Checkbox's tick, wiped in on `draw`, once it is
 * done, a cross in an octagon on an error and a dash when skipped. Decorative:
 * the step's title and status text say what it is.
 */
function StepMark({
  status,
  className,
  children,
}: {
  status: StepStatus | undefined
  className?: string
  children: ReactNode
}) {
  return (
    <IconTile
      {...stepTileLook[status ?? 'none']}
      size='xs'
      className={cn('grid', stepMarkerTransition, className)}
    >
      <span
        className={cn(
          glyphLayerClassName,
          'group-data-[status=complete]/step:opacity-0 group-data-[status=error]/step:opacity-0 group-data-[status=skipped]/step:opacity-0',
        )}
      >
        {children}
      </span>
      <span className={glyphLayerClassName}>
        <Glyph>
          <path
            d='M3 7.4 5.8 10.2 11 4.2'
            className={cn(
              choiceWipeClassName,
              '[transition-delay:var(--step-wait,0s)] group-data-[status=complete]/step:[clip-path:inset(0_0_0_0)]!',
            )}
          />
        </Glyph>
      </span>
      <span
        className={cn(
          glyphLayerClassName,
          'opacity-0 group-data-[status=error]/step:opacity-100',
        )}
      >
        <IconPlaceholder
          lucide='OctagonXIcon'
          tabler='IconCircleX'
          hugeicons='OctagonXIcon'
          phosphor='XCircleIcon'
          remixicon='RiSpam3Line'
          aria-hidden
        />
      </span>
      <span
        className={cn(
          glyphLayerClassName,
          'opacity-0 group-data-[status=skipped]/step:opacity-100',
        )}
      >
        <Glyph>
          <path d='M4 7h6' />
        </Glyph>
      </span>
    </IconTile>
  )
}

/** The hairline between two steps, and the fill that draws along it once the first is done. */
const stepLineClassName = 'bg-border pointer-events-none forced-colors:bg-[CanvasText]'
const stepLineFillClassName =
  'bg-primary absolute inset-0 transition-[scale] duration-(--motion-draw-duration) ease-(--motion-draw-easing) motion-reduce:transition-none forced-colors:bg-[Highlight]'

/**
 * A line on `draw` looks arrived about halfway through the role's duration,
 * which runs on to when its spring is at rest, so what follows it starts then.
 */
const STEP_ARRIVAL = 0.5

/**
 * How a step joins a move from step `from` to step `to`, in fractions of the
 * `draw` role's duration, so a move of any length takes as long as one step:
 * each line between the two fills (or, going back, empties from the far end)
 * in its share of the time, starting as the one before it arrives, and each
 * marker on the way changes once the line reaching it has arrived (or, going
 * back, the line out of it has gone). A step outside the move, and every
 * step when nothing moved, waits for nothing.
 */
function stepTiming(
  step: number,
  from: number,
  to: number,
): { lineDelay: number; lineSpan: number; markerWait: number } {
  const count = Math.abs(to - from)
  if (count === 0) return { lineDelay: 0, lineSpan: 1, markerWait: 0 }
  const lineSpan = 1 / count
  const turn = STEP_ARRIVAL / count
  const low = Math.min(from, to)
  const high = Math.max(from, to)
  const lineMoves = step >= low && step < high
  if (to > from) {
    return {
      lineDelay: lineMoves ? (step - from) * turn : 0,
      lineSpan: lineMoves ? lineSpan : 1,
      markerWait: step > from && step <= to ? (step - from) * turn : 0,
    }
  }
  return {
    lineDelay: lineMoves ? (from - 1 - step) * turn : 0,
    lineSpan: lineMoves ? lineSpan : 1,
    markerWait: step >= to && step < from ? (from - step) * turn : 0,
  }
}

export {
  StepMark,
  stepLineClassName,
  stepLineFillClassName,
  stepMarkerTransition,
  stepStatusText,
  stepTileLook,
  stepTiming,
}
export type { StepStatus }
