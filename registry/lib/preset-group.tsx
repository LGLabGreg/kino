'use client'

import {
  followPointer,
  highlightClassName,
  itemMatching,
  pickClassName,
} from '@/registry/lib/highlight'
import {
  followKey,
  pillBackdropClassName,
  pillClassName,
  pillEdgeClassName,
  pillItemClassName,
  pillItemLayout,
  pillRowClassName,
  pillTrackClassName,
} from '@/registry/lib/pill'
import { markMounted, mergeRefs } from '@/registry/lib/refs'
import { Button as ButtonPrimitive } from '@ui-sdk/react/button'
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useEffect,
  useMemo,
  useRef,
} from 'react'

import { cn } from '@/lib/utils'

/*
 * A column of presets beside a calendar, such as Today or Last 7 days, drawn
 * as a vertical Segmented control: the pill slides to the one marked
 * `data-selected`, and a backdrop follows the pointer and the focus. On a
 * phone, where they don't fit beside the calendar, they sit above it as wide
 * as it. Each picker renders its own presets in it, as buttons of ui-sdk's
 * that carry `presetProps`.
 */

const PRESET = '[data-preset]'

/** The pill's copy of the presets: inside it, a preset is only its label. */
const PresetCopyContext = createContext(false)

const presetLayout = cn(
  pillItemLayout,
  'h-auto min-h-[calc(var(--control-height)_-_6px)] justify-start py-1.5 text-start whitespace-normal',
)

function PresetGroup({
  className,
  children,
  'aria-label': ariaLabel = 'Presets',
  ...props
}: ComponentProps<'div'>) {
  const areaRef = useRef<HTMLDivElement>(null)
  const areaRefs = useMemo(() => mergeRefs(areaRef, markMounted), [])
  const pillRef = useRef<HTMLSpanElement>(null)
  const edgeRef = useRef<HTMLSpanElement>(null)
  const backdropRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const area = areaRef.current
    if (!area || !pillRef.current || !edgeRef.current || !backdropRef.current) return
    const picked = () => area.querySelector<HTMLElement>(`${PRESET}[data-selected]`)
    const stopPick = followKey(
      area,
      { key: pillRef.current, edge: edgeRef.current },
      { picked, attributes: ['data-selected'] },
    )
    const stopHover = followPointer(area, backdropRef.current, {
      itemOf: itemMatching(area, PRESET),
      focus: true,
    })
    return () => {
      stopPick()
      stopHover()
    }
  }, [])
  return (
    <div
      role='group'
      aria-label={ariaLabel}
      data-preset-group=''
      className={cn(pillTrackClassName, 'w-fit max-w-full max-sm:w-full', className)}
      {...props}
    >
      <div
        ref={areaRefs}
        className={cn('relative isolate flex flex-col', pillRowClassName)}
      >
        {children}
        <span
          ref={backdropRef}
          aria-hidden
          className={cn(highlightClassName, pillBackdropClassName)}
        />
        <span
          ref={edgeRef}
          aria-hidden
          className={cn(pickClassName, pillEdgeClassName, 'z-10')}
        />
        <span
          ref={pillRef}
          aria-hidden
          inert
          className={cn(pickClassName, pillClassName, 'z-10')}
        >
          <span className={cn('flex flex-col', pillRowClassName)}>
            <PresetCopyContext value>{children}</PresetCopyContext>
          </span>
        </span>
      </div>
    </div>
  )
}

/** Inside the pill's copy, a preset renders this in place of its button: only its label. */
function PresetCopy({
  className,
  children,
}: {
  className?: string
  children?: ReactNode
}) {
  return <span className={cn(presetLayout, className)}>{children}</span>
}

/** Whether a preset renders inside the pill's copy, where it is `PresetCopy`. */
function useIsPresetCopy() {
  return use(PresetCopyContext)
}

/** What a preset's button takes: the group finds it by `data-preset` and draws it in the group's look. */
function presetProps(className?: string) {
  return {
    'data-preset': '',
    className: cn(
      presetLayout,
      pillItemClassName,
      // Until the page runs and the pill is placed, the pick draws itself.
      '[[data-preset-group]_div:not([data-mounted])>&]:data-[selected]:bg-(--pill-key) [[data-preset-group]_div:not([data-mounted])>&]:data-[selected]:text-foreground [[data-preset-group]_div:not([data-mounted])>&]:data-[selected]:outline-1 [[data-preset-group]_div:not([data-mounted])>&]:data-[selected]:-outline-offset-1 [[data-preset-group]_div:not([data-mounted])>&]:data-[selected]:outline-(--pill-edge)',
      className,
    ),
  }
}

/**
 * One preset as a button of ui-sdk's, for a picker whose presets aren't
 * ui-sdk's own: `selected` marks the one the value matches, and inside the
 * pill's copy it is only its label.
 */
function Preset({
  selected,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof ButtonPrimitive>, 'className' | 'children'> & {
  selected: boolean
  className?: string
  children?: ReactNode
}) {
  if (useIsPresetCopy()) return <PresetCopy className={className}>{children}</PresetCopy>
  return (
    <ButtonPrimitive
      data-selected={selected ? '' : undefined}
      aria-pressed={selected}
      {...presetProps(className)}
      {...props}
    >
      {children}
    </ButtonPrimitive>
  )
}

/** The presets beside a calendar in a flex row, as the Date picker lays them: on a phone they wrap above it. */
const presetsBesideClassName =
  'flex-row flex-wrap items-start gap-(--surface-gap) max-sm:justify-center'

export {
  Preset,
  PresetCopy,
  PresetGroup,
  presetProps,
  presetsBesideClassName,
  useIsPresetCopy,
}
