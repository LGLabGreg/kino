'use client'

import { Button } from '@/registry/components/kino/button'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import { useControllable } from '@/registry/lib/controllable'
import {
  NoticeIcon,
  noticeActionsClassName,
  noticeDescriptionClassName,
  noticeTextClassName,
  noticeTitleClassName,
  type NoticeType,
} from '@/registry/lib/notice'
import {
  collapseClassName,
  type CollapseGap,
  collapseGapClassNames,
  followHeight,
  followPanelContent,
} from '@/registry/lib/resize'
import {
  CollapsiblePanel as CollapsiblePanelPrimitive,
  Collapsible as CollapsiblePrimitive,
  createCollapsibleController,
} from '@ui-sdk/react/collapsible'
import { cva } from 'class-variance-authority'
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { cn } from '@/lib/utils'

/*
 * A message that sits in the page: the Toast's icon, title and description in
 * a box of their own. One that opens or closes after the page has loaded
 * grows or shrinks on its height, as an Accordion's panel does, so what is
 * below it moves; while it closes it keeps what it last said. A change of
 * type rolls its icon to the next and crossfades its colours, and the box
 * glides to its new height when the text changes.
 */

const alertVariants = cva(
  'flex items-start gap-3 rounded-(--surface-radius) p-(--surface-padding) text-sm ring-1 ring-inset [transition:color_var(--motion-press-duration)_var(--motion-press-fade-easing),background-color_var(--motion-press-duration)_var(--motion-press-fade-easing),box-shadow_var(--motion-press-duration)_var(--motion-press-fade-easing),height_var(--motion-layout-duration)_var(--motion-layout-easing)] motion-reduce:transition-[color,background-color,box-shadow] motion-reduce:duration-(--motion-press-duration) motion-reduce:ease-(--motion-press-fade-easing) has-data-alert-close:pe-[calc(var(--surface-padding)-(--spacing(2)))] forced-colors:outline forced-colors:-outline-offset-1',
  {
    variants: {
      type: {
        info: 'bg-card text-card-foreground ring-foreground/10',
        loading: 'bg-card text-card-foreground ring-foreground/10',
        // The Badge's tints. A success's and a warning's title is their foreground colour, for 4.5:1.
        success:
          'bg-success/6 text-success-foreground ring-success/25 dark:bg-success/12 dark:ring-success/35',
        warning:
          'bg-warning/6 text-warning-foreground ring-warning/25 dark:bg-warning/12 dark:ring-warning/35',
        // An error's title takes a fifth of the foreground, as the Badge's text does, for 4.5:1.
        error:
          'bg-destructive/6 text-[color-mix(in_oklch,var(--destructive),var(--foreground)_20%)] ring-destructive/25 dark:bg-destructive/12 dark:ring-destructive/35',
      },
    },
    defaultVariants: { type: 'info' },
  },
)

interface Shown {
  type: NoticeType
  icon: ReactNode
  children: ReactNode
}

/**
 * What the alert shows: what it was given while it is open, and what it last
 * showed while it closes, so its message never empties as it shrinks away.
 */
function shownAfter(previous: Shown, next: Shown, open: boolean): Shown {
  if (!open) return previous
  if (
    previous.type === next.type &&
    previous.icon === next.icon &&
    previous.children === next.children
  )
    return previous
  return next
}

function useShown(next: Shown, open: boolean) {
  const [shown, setShown] = useState(next)
  const after = shownAfter(shown, next, open)
  if (after !== shown) setShown(after)
  return after
}

/**
 * The alert's own box, which mounts with the panel. When its text changes
 * height the box glides to it, its bottom edge in view all the way, and the
 * panel follows the box. The panel fades its child in and out, so the box
 * sits one level in, where its colours keep their own transition.
 */
function AlertSurface({
  gap,
  className,
  children,
  ...props
}: ComponentProps<'div'> & { gap: CollapseGap }) {
  const ref = useRef<HTMLDivElement>(null)
  const surfaceRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const outer = ref.current
    const panel = outer?.parentElement
    if (!outer || !panel || !surfaceRef.current || !innerRef.current) return
    // The box first, so the panel finds it already moving.
    const stopBox = followHeight(surfaceRef.current, innerRef.current)
    const stopPanel = followPanelContent(panel, outer, '--collapsible-panel-height')
    return () => {
      stopBox()
      stopPanel()
    }
  }, [])

  return (
    <div ref={ref} className={collapseGapClassNames[gap]}>
      <div ref={surfaceRef} className={cn('overflow-clip', className)} {...props}>
        <div ref={innerRef} className='flex min-w-0 flex-1 items-start gap-3'>
          {children}
        </div>
      </div>
    </div>
  )
}

/** Names the alert by its title, for a screen reader's list of regions and for an agent. */
const AlertTitleContext = createContext<((id: string | null) => void) | null>(null)

/**
 * A message in the page. It is a live region from the start: what it says
 * when it opens, or when its text changes, is read out, at once for an
 * `error` and when the screen reader is free for any other type. What it says
 * as the page loads is read in its place. Given `open`, it stays in the tree
 * while closed, and opening or closing it moves what is below it.
 */

function Alert({
  type = 'info',
  icon,
  showCloseButton = false,
  open: openProp,
  defaultOpen = true,
  onOpenChange,
  gap = 'none',
  className,
  children,
  ...props
}: Omit<
  ComponentProps<typeof CollapsiblePrimitive>,
  'className' | 'render' | 'disabled' | 'defaultOpen' | 'children' | 'controller'
> & {
  className?: string
  children?: ReactNode
  /** Its kind, which picks its icon and colour. */
  type?: NoticeType
  /** An icon in place of the type's own, or `null` for none. */
  icon?: ReactNode
  /** A button at its end that closes it. */
  showCloseButton?: boolean
  defaultOpen?: boolean
  /** Space above or below it that opens and closes with it, so closed it takes none. */
  gap?: CollapseGap
}) {
  const [open, setOpen] = useControllable(openProp, defaultOpen, onOpenChange)
  const shown = useShown({ type, icon, children }, open)
  const [controller] = useState(createCollapsibleController)
  const [titleId, setTitleId] = useState<string | null>(null)

  return (
    <CollapsiblePrimitive
      data-alert=''
      data-type={shown.type}
      role={shown.type === 'error' ? 'alert' : 'status'}
      aria-labelledby={titleId ?? undefined}
      open={open}
      onOpenChange={setOpen}
      controller={controller}
      // Without its close button the page opens and closes it, so an agent can't either.
      disabled={!showCloseButton}
      // Closed, it stays in the page as an empty live region, so what it says when it opens is read out.
      className={cn('group/alert min-w-0', className)}
      {...props}
    >
      <CollapsiblePanelPrimitive
        data-alert-panel=''
        // Clipped down the page only, so the close button's focus ring keeps its sides.
        className={cn(
          collapseClassName,
          'overflow-y-clip [--collapse-height:var(--collapsible-panel-height)]',
        )}
      >
        <AlertSurface
          gap={gap}
          data-slot='alert-surface'
          className={alertVariants({ type: shown.type })}
        >
          <NoticeIcon data-slot='alert-icon' type={shown.type} icon={shown.icon} />
          <div data-slot='alert-content' className={noticeTextClassName}>
            <AlertTitleContext value={setTitleId}>{shown.children}</AlertTitleContext>
          </div>
          {showCloseButton ? (
            <AlertClose
              onClick={(event) =>
                controller.close({ reason: 'trigger-press', event: event.nativeEvent })
              }
            />
          ) : null}
        </AlertSurface>
      </CollapsiblePanelPrimitive>
    </CollapsiblePrimitive>
  )
}

function AlertTitle({ id, className, ...props }: ComponentProps<'div'>) {
  const own = useId()
  const titleId = id ?? own
  const name = use(AlertTitleContext)
  useLayoutEffect(() => {
    name?.(titleId)
    return () => name?.(null)
  }, [name, titleId])
  return (
    <div
      id={titleId}
      data-slot='alert-title'
      className={cn(noticeTitleClassName, className)}
      {...props}
    />
  )
}

function AlertDescription({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot='alert-description'
      className={cn(
        noticeDescriptionClassName,
        // A tinted alert's takes more of the foreground than its title, for 4.5:1 on the tint.
        'group-data-[type=error]/alert:text-[color-mix(in_oklch,var(--destructive),var(--foreground)_40%)] group-data-[type=success]/alert:text-[color-mix(in_oklch,var(--success-foreground),var(--foreground)_30%)] group-data-[type=warning]/alert:text-[color-mix(in_oklch,var(--warning-foreground),var(--foreground)_30%)] **:[a]:hover:text-foreground **:[a]:underline **:[a]:underline-offset-3',
        className,
      )}
      {...props}
    />
  )
}

/** A row of buttons or links under the description. */
function AlertActions({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot='alert-actions'
      className={cn(noticeActionsClassName, className)}
      {...props}
    />
  )
}

function AlertClose({ className, children, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button
      data-alert-close=''
      variant='ghost'
      size='icon-xs'
      aria-label='Close'
      className={cn('-mt-0.5 text-current/70 hover:text-current', className)}
      {...props}
    >
      {children ?? (
        <IconPlaceholder
          lucide='XIcon'
          tabler='IconX'
          hugeicons='Cancel01Icon'
          phosphor='XIcon'
          remixicon='RiCloseLine'
          aria-hidden
        />
      )}
    </Button>
  )
}

export { Alert, AlertActions, AlertDescription, AlertTitle, alertVariants, shownAfter }
