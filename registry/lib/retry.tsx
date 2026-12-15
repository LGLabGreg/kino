import { IconPlaceholder } from '@/registry/icons/icon-placeholder'

/*
 * Doing something again after it failed or stopped: one word and one icon
 * for every part that offers it, so a reply, a tool, an image and a run all
 * read the same.
 */

/** What a button that does it again says. */
const retryLabel = 'Try again'

/** Its icon: an arrow turning clockwise. `data-icon` places it beside a Button's words. */
function RetryIcon(props: { 'data-icon'?: 'inline-start' }) {
  return (
    <IconPlaceholder
      lucide='RotateCwIcon'
      tabler='IconRotateClockwise'
      hugeicons='RotateClockwiseIcon'
      phosphor='ArrowClockwiseIcon'
      remixicon='RiRestartLine'
      aria-hidden
      {...props}
    />
  )
}

export { RetryIcon, retryLabel }
