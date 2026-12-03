import { IconPlaceholder } from '@/registry/icons/icon-placeholder'

/*
 * A chip: a small piece that stands for one value, such as a tag in the Tag
 * input or a token in the Token input's text. Every chip takes its look,
 * its remove button and its exit from here, so they all read as one.
 */

/**
 * Its look. Its side padding is the component's: a remove button at the end
 * takes its place. One that can't be taken as it is (`data-invalid`) turns
 * destructive, and dashed under forced colours; the component says why.
 * `--chip-height` sets its height, the xs control's by default: a field
 * whose chips sit in its text's lines sets a line's.
 */
const chipClassName =
  'bg-muted text-foreground flex h-(--chip-height,var(--control-height-xs)) max-w-full min-w-0 shrink-0 cursor-default items-center gap-1 rounded-(--control-radius-xs) text-xs font-medium select-none forced-colors:border [&_svg:not([class*="size-"])]:size-3 data-invalid:bg-destructive/10 data-invalid:text-destructive dark:data-invalid:bg-destructive/20 forced-colors:data-invalid:outline-1 forced-colors:data-invalid:outline-offset-1 forced-colors:data-invalid:outline-dashed'

/**
 * How it arrives once its field has painted (`data-mounted` on the element
 * named in the component's own `group-`/`in-` variant), and how a copy of it
 * leaves (`data-leaving`, from `leaveAsCopy` in the flow lib): it fades and
 * shrinks where it was, on `exit`. The component's own transition names
 * opacity and scale on `enter`.
 */
const chipLeavingClassName =
  'data-leaving:opacity-0 motion-safe:data-leaving:scale-95 data-leaving:[transition:opacity_var(--motion-exit-duration)_var(--motion-exit-easing),scale_var(--motion-exit-duration)_var(--motion-exit-easing),translate_var(--motion-layout-duration)_var(--motion-layout-easing)]'

/**
 * A chip in a list that flows (`useFlowList` in the flow lib, the list
 * `group/flow` and marked `data-mounted`): it scales in on `enter` once the
 * list has painted and glides to a new place on `layout`, and its copy leaves
 * on `chipLeavingClassName`'s exit, which goes beside it.
 */
const chipFlowClassName =
  '[transition:opacity_var(--motion-enter-duration)_var(--motion-enter-easing),scale_var(--motion-enter-duration)_var(--motion-enter-easing),translate_var(--motion-layout-duration)_var(--motion-layout-easing)] group-data-mounted/flow:starting:opacity-0 motion-safe:group-data-mounted/flow:starting:scale-95 data-[flow=start]:[transition:opacity_var(--motion-enter-duration)_var(--motion-enter-easing),scale_var(--motion-enter-duration)_var(--motion-enter-easing)] motion-reduce:[transition:opacity_var(--motion-enter-duration)_var(--motion-enter-easing)] motion-reduce:data-leaving:[transition:opacity_var(--motion-exit-duration)_var(--motion-exit-easing)]'

/** Its remove button: as tall as the chip, square, at its end. */
const chipRemoveClassName =
  'text-muted-foreground hover:text-foreground hover:bg-foreground/10 focus-visible:ring-ring/50 grid size-(--chip-height,var(--control-height-xs)) shrink-0 place-items-center rounded-(--control-radius-xs) transition-[color,background-color,box-shadow] duration-(--motion-press-duration) ease-(--motion-press-fade-easing) focus-visible:ring-3 focus-visible:outline-hidden'

/** The cross on a chip's remove button: an xs icon button's size, larger than the chip's own icons. */
function ChipRemoveIcon() {
  return (
    <IconPlaceholder
      lucide='XIcon'
      tabler='IconX'
      hugeicons='Cancel01Icon'
      phosphor='XIcon'
      remixicon='RiCloseLine'
      className='size-3.5'
      aria-hidden
    />
  )
}

export {
  ChipRemoveIcon,
  chipClassName,
  chipFlowClassName,
  chipLeavingClassName,
  chipRemoveClassName,
}
