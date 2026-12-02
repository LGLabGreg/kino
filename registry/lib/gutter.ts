/**
 * The side padding every page block's content sits on, so blocks stacked on
 * one page line up at their edges. A block fills its container and never caps
 * its own width: the room it needs is the buyer's layout to give.
 *
 * It goes on an element inside the block's `@container` root, never on the
 * root itself, whose query would read the box around the block. Its query has
 * no name, so chrome beside a block, such as a store's header above it, sits
 * in a container as wide as the block to step with it.
 */
export const pageGutterClassName =
  'px-(--surface-padding-lg) @3xl:px-[calc(var(--surface-padding-lg)*2)]'
