'use client'

import { GlideContent, popupCardClassName, PopupCardSurface } from '@/registry/lib/glide'
import {
  PanelHandle,
  panelBodyFrameClassName,
  panelFooterTint,
  panelSheetBackdropClassName,
  panelSheetClearBackdropClassName,
  popupSheetClassName,
  popupSheetPanelClassName,
  useScrollRegion,
  useTriggerId,
} from '@/registry/lib/panel'
import {
  HOVER_DELAY,
  POPUP_COLLISION_PADDING,
  popupGrowBoxClassName,
  HeldAsItCloses,
  popupGrowContentClassName,
  popupPlacedContentClassName,
  usePopupClose,
  popupPlacedClassName,
  popupSurfaceClassName,
  usePopupPresentation,
} from '@/registry/lib/popup'
import { mergeRefs } from '@/registry/lib/refs'
import { Field as FieldPrimitive } from '@ui-sdk/react/field'
import {
  Popover as PopoverPrimitive,
  PopoverClose as PopoverClosePrimitive,
  PopoverContent as PopoverContentPrimitive,
  PopoverDescription as PopoverDescriptionPrimitive,
  PopoverTitle as PopoverTitlePrimitive,
  PopoverTrigger as PopoverTriggerPrimitive,
} from '@ui-sdk/react/popover'
import { type PartProps, renderElement } from '@ui-sdk/react/primitive'
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  type Ref,
  use,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { cn } from '@/lib/utils'

/** Why the popover opened or closed, as `onOpenChange` hears it. */
type PopoverOpenChangeDetails = Parameters<
  NonNullable<ComponentProps<typeof PopoverPrimitive>['onOpenChange']>
>[1]

/* Whether the content is laid out as a panel, which its header and body pad for. */
const PanelContext = createContext(false)

/* Tells the popover where its trigger is, to read the motion preference there. */
const TriggerContext = createContext<((element: HTMLElement | null) => void) | null>(null)

/**
 * With `openOnHover`, it waits 200ms before it opens. With
 * `presentation='auto'`, a small touch screen opens it as a sheet from the
 * bottom edge, unless motion is reduced around its trigger: ui-sdk slides the
 * sheet in on a spring of its own, which reduced motion can't stop, so it
 * opens as a popover then (`popupPresentation`).
 */
function Popover({
  delay = HOVER_DELAY,
  presentation = 'popover',
  ...props
}: ComponentProps<typeof PopoverPrimitive>) {
  const [shown, setTrigger] = usePopupPresentation(presentation)
  return (
    <TriggerContext value={setTrigger}>
      <PopoverPrimitive delay={delay} presentation={shown} {...props} />
    </TriggerContext>
  )
}

function PopoverTrigger({
  ref,
  ...props
}: ComponentProps<typeof PopoverTriggerPrimitive>) {
  const setTrigger = use(TriggerContext)
  const own = useMemo(() => mergeRefs(ref, setTrigger), [ref, setTrigger])
  const id = useTriggerId()
  return <PopoverTriggerPrimitive ref={own} id={id} {...props} />
}

function PopoverClose(props: ComponentProps<typeof PopoverClosePrimitive>) {
  return <PopoverClosePrimitive {...props} />
}

/* A footer's tint and padding, set on each popup so one opened inside a sheet keeps its own. */
const popoverFooterClassName = cn(
  panelFooterTint,
  '[--popover-footer-safe:0px] [--popover-footer-y:--spacing(2)] [--popover-footer:transparent] data-[presentation=sheet]:[--popover-footer-safe:env(safe-area-inset-bottom)] data-[presentation=sheet]:[--popover-footer-y:var(--surface-padding)] data-[presentation=sheet]:[--popover-footer:var(--panel-footer)]',
)

/** What every popup on Popover's look puts on ui-sdk's content: placed, and as a sheet, as wide as the screen up to 40rem, its backdrop aside. */
const popoverContentClassName = cn(
  popupPlacedClassName,
  // Drawn in place, it takes the pointer even inside a layer that lets it through.
  'pointer-events-auto border-0 p-0',
  'flex max-h-(--available-height) max-w-(--available-width) flex-col text-sm',
  popupSheetClassName,
  popoverFooterClassName,
)

/** How a placed popover opens, closes and moves: `grow` out of its trigger, or `glide` as a Hover card, to a new anchor too. */
type PopoverMotion = 'grow' | 'glide'

/**
 * The box inside ui-sdk's content, and what's in it: it grows out from under
 * its trigger and fades where it is to close, or as a sheet, it has a handle. For a
 * popup of ui-sdk's on the Popover's look, such as the Date picker's, as a
 * function of its content's state.
 */
function PopoverBox({
  presentation,
  className,
  children,
}: {
  presentation: 'popover' | 'sheet'
  className?: string
  children?: ReactNode
}) {
  return (
    <div
      className={cn(
        'flex min-h-0 flex-1 flex-col',
        presentation === 'sheet'
          ? popupSheetPanelClassName
          : cn(
              'relative rounded-(--surface-radius)',
              popupSurfaceClassName,
              popupGrowBoxClassName,
            ),
      )}
    >
      {presentation === 'sheet' ? <PanelHandle /> : null}
      <PopoverScroller
        shown={presentation === 'sheet' ? 'sheet' : 'grow'}
        className={className}
      >
        {children}
      </PopoverScroller>
    </div>
  )
}

/**
 * The box and what's in it. It grows out from under its trigger and fades
 * where it is to close, or with `motion='glide'`, opens and closes as a Hover card
 * and glides to its new place and size when its anchor moves. As a sheet, it
 * is as wide as the screen up to 40rem, over a dim unless `backdrop` is
 * false, for a popup that brings its own. `className` goes to the content
 * inside the box, which is `--popover-width` wide (18rem); every other prop
 * goes to ui-sdk's content. Content taller than the space left on screen
 * scrolls. With `layout='panel'`, it holds a header, a body that scrolls on
 * its own and a footer, each padded to the box's edges, and with
 * `layout='list'`, rows with a padding of their own, close to its edges.
 */
function PopoverContent({
  className,
  children,
  side = 'bottom',
  align = 'center',
  sideOffset = 6,
  inline,
  motion = 'grow',
  backdrop = true,
  anchor,
  layout = 'stack',
  ref,
  ...props
}: Omit<ComponentProps<typeof PopoverContentPrimitive>, 'className' | 'children'> & {
  className?: string
  children?: ReactNode
  motion?: PopoverMotion
  backdrop?: boolean
  layout?: 'stack' | 'panel' | 'list'
}) {
  const panel = layout === 'panel'
  const inside = cn(
    panel && 'min-h-0 gap-0 p-0',
    layout === 'list' && 'gap-0 [--popover-edge:--spacing(1.5)]',
    className,
  )
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const own = useMemo(() => mergeRefs(ref, setElement), [ref])
  const { settled } = usePopupClose(element)
  const {
    props: { className: contentClassName, ...contentProps },
  } = usePopoverContent(undefined, { backdrop })
  useLayoutEffect(() => {
    if (element) placeAgain(element)
  }, [element, anchor])
  const glides = (presentation: 'popover' | 'sheet') =>
    presentation === 'popover' && motion === 'glide'
  return (
    <PopoverContentPrimitive
      {...contentProps}
      ref={own}
      className={({ presentation }) =>
        cn(contentClassName, glides(presentation) && popupCardClassName)
      }
      side={side}
      align={align}
      sideOffset={sideOffset}
      inline={inline}
      anchor={anchor}
      {...props}
    >
      {({ open, presentation }) =>
        glides(presentation) ? (
          <>
            <PopupCardSurface />
            <GlideContent>
              <PopoverScroller shown='glide' className={inside}>
                <OwnFields>
                  <HeldAsItCloses open={open} settled={settled}>
                    <PanelContext value={panel}>{children}</PanelContext>
                  </HeldAsItCloses>
                </OwnFields>
              </PopoverScroller>
            </GlideContent>
          </>
        ) : (
          <PopoverBox presentation={presentation} className={inside}>
            <OwnFields>
              <HeldAsItCloses open={open} settled={settled}>
                <PanelContext value={panel}>{children}</PanelContext>
              </HeldAsItCloses>
            </OwnFields>
          </PopoverBox>
        )
      }
    </PopoverContentPrimitive>
  )
}

/**
 * Starts the popup's own field scope: ui-sdk (0.1.0-beta.26) hands a Field
 * around the trigger to the controls inside the popup too, so its label
 * named the Emoji picker's search "Message". A field of no name of its own
 * lays out nothing, and its controls take their own names. https://github.com/vercel-labs/ui/issues/2382
 */
function OwnFields({ children }: { children: ReactNode }) {
  return <FieldPrimitive className='contents'>{children}</FieldPrimitive>
}

/**
 * Places a popup again at once, for a new anchor. ui-sdk (0.1.0-beta.26)
 * places it again when its side or offsets change, not its anchor: it waits
 * for a change on the page outside the popup, or for its check every 500ms,
 * so a tour's card sat still for up to half a second after Next. An
 * attribute on its parent, set and taken off in one go, is such a change. https://github.com/vercel-labs/ui/issues/2383
 */
function placeAgain(popup: HTMLElement) {
  const parent = popup.parentElement
  if (!parent) return
  parent.toggleAttribute('data-popover-placing')
  parent.toggleAttribute('data-popover-placing')
}

/**
 * What scrolls inside the box. While it scrolls it takes focus, so the keyboard
 * can scroll it, as a region named by the title. It mounts with the open
 * popup, so it measures what it holds then.
 */
function PopoverScroller({
  shown,
  className,
  children,
}: {
  shown: 'sheet' | PopoverMotion
  className?: string
  children: ReactNode
}) {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const region = useScrollRegion(scrollerRef, contentRef)
  return (
    <div
      className={cn(
        panelBodyFrameClassName,
        // A gliding box is drawn by its clip, so the frame takes its corner and its room on screen.
        shown === 'glide'
          ? 'max-h-(--popup-available-height) rounded-(--surface-radius)'
          : 'rounded-[inherit]',
      )}
    >
      <div
        ref={scrollerRef}
        {...region}
        className='scrollbar-thin flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain rounded-[inherit] focus-visible:outline-hidden'
      >
        <div
          ref={contentRef}
          className={cn(
            'flex max-w-full flex-col gap-(--surface-gap) p-(--popover-edge) wrap-break-word',
            shown === 'sheet'
              ? '[--popover-edge:var(--surface-padding-lg)]'
              : cn(
                  'w-(--popover-width,--spacing(72)) [--popover-edge:var(--surface-padding)]',
                  shown === 'glide'
                    ? cn(
                        popupGrowContentClassName,
                        'group-data-instant/popup:transition-none',
                      )
                    : popupPlacedContentClassName,
                ),
            className,
            // A sheet is as wide as the screen, whatever width the popover has.
            shown === 'sheet' && 'w-full max-w-none',
          )}
        >
          {children}
        </div>
      </div>
    </div>
  )
}

function PopoverHeader({
  className,
  render,
  ...props
}: Omit<PartProps<'div'>, 'className'> & { className?: string }) {
  const panel = use(PanelContext)
  return renderElement(
    'div',
    {
      'data-slot': 'popover-header',
      className: cn(
        'flex flex-col gap-1',
        panel && 'shrink-0 px-(--popover-edge) pt-(--popover-edge)',
        className,
      ),
      ...props,
    },
    render,
  )
}

function PopoverTitle({
  className,
  ...props
}: Omit<ComponentProps<typeof PopoverTitlePrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <PopoverTitlePrimitive
      className={cn('text-sm leading-snug font-medium', className)}
      {...props}
    />
  )
}

function PopoverDescription({
  className,
  ...props
}: Omit<ComponentProps<typeof PopoverDescriptionPrimitive>, 'className'> & {
  className?: string
}) {
  return (
    <PopoverDescriptionPrimitive
      className={cn('text-muted-foreground text-sm text-pretty', className)}
      {...props}
    />
  )
}

/**
 * What scrolls between a header and a footer, for a popover laid out as a
 * panel (`layout='panel'`, with a height on `PopoverContent` if it should
 * keep one), where it pads to the box's sides and bottom. `className` goes
 * to its content. While it scrolls it takes focus, so the keyboard can
 * scroll it, as a region named by the title. A scroller clips what pokes past
 * its edge, so it reaches a ring's width (3px) up into the header's padding
 * and keeps that much above its content: a focused field on its first row
 * keeps its whole ring, and nothing moves.
 */
function PopoverBody({ className, children, ref, ...props }: ComponentProps<'div'>) {
  const panel = use(PanelContext)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const region = useScrollRegion(scrollerRef, contentRef)
  const own = useMemo(() => mergeRefs(scrollerRef, ref), [ref])
  return (
    <div className={panelBodyFrameClassName}>
      <div
        ref={own}
        data-slot='popover-body'
        {...region}
        className='scrollbar-thin -mt-0.75 min-h-0 flex-1 overflow-y-auto overscroll-contain pt-0.75 focus-visible:outline-hidden'
        {...props}
      >
        <div
          ref={contentRef}
          className={cn(
            'flex flex-col',
            panel && 'px-(--popover-edge) pb-(--popover-edge)',
            className,
          )}
        >
          {children}
        </div>
      </div>
    </div>
  )
}

/**
 * Under a panel's body, such as a link to the settings. As a sheet, it takes
 * a panel footer's tint and padding, down past the screen's rounded corners.
 */
function PopoverFooter({
  className,
  render,
  ...props
}: Omit<PartProps<'div'>, 'className'> & { className?: string }) {
  return renderElement(
    'div',
    {
      'data-slot': 'popover-footer',
      className: cn(
        'relative flex shrink-0 items-center gap-2 border-t border-line bg-(--popover-footer) px-(--popover-edge) py-(--popover-footer-y) after:absolute after:inset-x-0 after:top-full after:h-(--popover-footer-safe) after:bg-inherit',
        className,
      ),
      ...props,
    },
    render,
  )
}

/**
 * What a popup on the Popover's look puts on ui-sdk's content part: its ref,
 * its offset and padding from the screen's edges, and its class, which as a
 * sheet dims and blurs the page behind it unless `backdrop` is false.
 */
function usePopoverContent(
  ref: Ref<HTMLDivElement> | undefined,
  { backdrop = true }: { backdrop?: boolean } = {},
) {
  return {
    props: {
      ref,
      sideOffset: 6,
      collisionPadding: POPUP_COLLISION_PADDING,
      arrowPadding: 0,
      className: cn(
        popoverContentClassName,
        backdrop ? panelSheetBackdropClassName : panelSheetClearBackdropClassName,
      ),
    },
  }
}

export {
  Popover,
  PopoverBody,
  PopoverBox,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverFooter,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  OwnFields,
  usePopoverContent,
}
export type { PopoverMotion, PopoverOpenChangeDetails }
