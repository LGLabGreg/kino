'use client'

import { IconTile } from '@/registry/components/kino/icon-tile'
import { Spinner } from '@/registry/components/kino/spinner'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import { Swap } from '@/registry/lib/swap'
import type { ComponentProps, ReactNode } from 'react'

import { cn } from '@/lib/utils'

/*
 * What a Toast and an Alert share: the icon for each kind of message, which
 * rolls into the next when the kind changes, and the type of the title and
 * description beside it.
 */

type NoticeType = 'info' | 'success' | 'warning' | 'error' | 'loading'

/** Each kind's icon where it stands alone in a line of text or a control: a sign in its status colour, so it reads without a tile. */
const NOTICE_INLINE_ICONS: Record<NoticeType, ReactNode> = {
  loading: <Spinner key='loading' className='text-muted-foreground' />,
  success: (
    <IconPlaceholder
      key='success'
      lucide='CircleCheckIcon'
      tabler='IconCircleCheck'
      hugeicons='CheckmarkCircle02Icon'
      phosphor='CheckCircleIcon'
      remixicon='RiCheckboxCircleLine'
      className='text-success'
      aria-hidden
    />
  ),
  error: (
    <IconPlaceholder
      key='error'
      lucide='CircleAlertIcon'
      tabler='IconAlertCircle'
      hugeicons='AlertCircleIcon'
      phosphor='WarningCircleIcon'
      remixicon='RiErrorWarningLine'
      className='text-destructive'
      aria-hidden
    />
  ),
  warning: (
    <IconPlaceholder
      key='warning'
      lucide='TriangleAlertIcon'
      tabler='IconAlertTriangle'
      hugeicons='Alert02Icon'
      phosphor='WarningIcon'
      remixicon='RiAlertLine'
      className='text-warning-foreground'
      aria-hidden
    />
  ),
  info: (
    <IconPlaceholder
      key='info'
      lucide='InfoIcon'
      tabler='IconInfoCircle'
      hugeicons='InformationCircleIcon'
      phosphor='InfoIcon'
      remixicon='RiInformationLine'
      className='text-muted-foreground'
      aria-hidden
    />
  ),
}

/** Each kind's icon inside its Icon tile, which gives it its shape and colour: a bare sign. An error is a cross in an octagon, never a bare cross, which reads as the close button beside it. */
const NOTICE_ICONS: Record<NoticeType, ReactNode> = {
  loading: <Spinner key='loading' />,
  success: (
    <IconPlaceholder
      key='success'
      lucide='CheckIcon'
      tabler='IconCheck'
      hugeicons='Tick02Icon'
      phosphor='CheckIcon'
      remixicon='RiCheckLine'
      aria-hidden
    />
  ),
  error: (
    <IconPlaceholder
      key='error'
      lucide='OctagonXIcon'
      tabler='IconCircleX'
      hugeicons='OctagonXIcon'
      phosphor='XCircleIcon'
      remixicon='RiSpam3Line'
      aria-hidden
    />
  ),
  warning: (
    <IconPlaceholder
      key='warning'
      lucide='TriangleAlertIcon'
      tabler='IconAlertTriangle'
      hugeicons='Alert02Icon'
      phosphor='WarningIcon'
      remixicon='RiAlertLine'
      aria-hidden
    />
  ),
  info: (
    <IconPlaceholder
      key='info'
      lucide='InfoIcon'
      tabler='IconInfoCircle'
      hugeicons='InformationCircleIcon'
      phosphor='InfoIcon'
      remixicon='RiInformationLine'
      aria-hidden
    />
  ),
}

/** Each kind's Icon tile tone: its status colour, and neutral for news and waiting. */
const NOTICE_TONES = {
  loading: 'neutral',
  info: 'neutral',
  success: 'success',
  warning: 'warning',
  error: 'destructive',
} as const satisfies Record<NoticeType, 'neutral' | 'success' | 'warning' | 'destructive'>

function isNoticeType(type: string | undefined): type is NoticeType {
  return type !== undefined && Object.hasOwn(NOTICE_ICONS, type)
}

/** The icon to show in a line of text or a control, in its status colour: `icon` when it is given, even as `null` for none, or else `type`'s own. */
function noticeIcon(type: string | undefined, icon: ReactNode): ReactNode {
  if (icon !== undefined) return icon
  return isNoticeType(type) ? NOTICE_INLINE_ICONS[type] : undefined
}

/**
 * The icon for a kind of message where it stands alone in a line, as a sign
 * in its status colour with no tile, level with the line: `type`'s own, or
 * `icon` in its place. The icon that leaves rolls out as the next rolls in.
 */
function NoticeGlyph({
  type,
  icon,
  className,
  ...props
}: ComponentProps<'span'> & { type?: string; icon?: ReactNode }) {
  const shown = noticeIcon(type, icon)
  if (shown === undefined || shown === null || shown === false) return null
  return (
    <span
      aria-hidden
      className={cn(
        "flex h-5 shrink-0 items-center [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      <Swap roll>{shown}</Swap>
    </span>
  )
}

/**
 * The icon for a kind of message in an Icon tile of its tone, level with the
 * title's first line: `type`'s own, or `icon` in its place. The icon that leaves rolls out as the next
 * rolls in, so the loading spinner turns into the result.
 */
function NoticeIcon({
  type,
  icon,
  className,
  ...props
}: ComponentProps<'span'> & { type?: string; icon?: ReactNode }) {
  const shown =
    icon !== undefined ? icon : isNoticeType(type) ? NOTICE_ICONS[type] : undefined
  if (shown === undefined || shown === null || shown === false) return null
  return (
    // Level with the title's first line, the tile's extra height shared above and below it.
    <span
      aria-hidden
      className={cn('flex h-5 shrink-0 items-center', className)}
      {...props}
    >
      <IconTile size='xs' tone={isNoticeType(type) ? NOTICE_TONES[type] : 'neutral'}>
        <Swap roll>{shown}</Swap>
      </IconTile>
    </span>
  )
}

/** The column beside the icon: the title, the description and the actions. */
const noticeTextClassName = 'flex min-w-0 flex-1 flex-col gap-0.5 py-px'

const noticeTitleClassName = 'text-sm leading-5 font-medium wrap-break-word'

const noticeDescriptionClassName =
  'text-muted-foreground text-sm leading-5 wrap-break-word'

/** The row of actions under the description. */
const noticeActionsClassName = 'mt-2 flex flex-wrap gap-2'

export {
  isNoticeType,
  NoticeGlyph,
  NoticeIcon,
  noticeIcon,
  noticeActionsClassName,
  noticeDescriptionClassName,
  noticeTextClassName,
  noticeTitleClassName,
  type NoticeType,
}
