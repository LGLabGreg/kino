'use client'

import { Button } from '@/registry/components/kino/button'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import {
  ChipRemoveIcon,
  chipClassName,
  chipFlowClassName,
  chipLeavingClassName,
  chipRemoveClassName,
} from '@/registry/lib/chip'
import { useFlowList } from '@/registry/lib/flow'
import { Button as ButtonPrimitive } from '@ui-sdk/react/button'

import { cn } from '@/lib/utils'

/*
 * The filters applied to a list, such as a table's rows, a shop's products
 * or a product's reviews: each a chip that takes itself off, arriving and
 * leaving in place, with Clear all once there are two.
 */

/** One filter applied, as its chip says it. */
type Applied = { key: string; label: string }

/**
 * The filters applied, each a chip that takes itself off, and Clear all once
 * there are two. Each handler is called as the change is made, with the chip
 * pressed for `onRemove`; move focus there, as what was pressed is gone.
 */
function AppliedFilters({
  applied,
  onRemove,
  onClear,
}: {
  applied: readonly Applied[]
  onRemove: (key: string, chip: HTMLElement) => void
  onClear: () => void
}) {
  const chips = useFlowList<HTMLUListElement>()
  return (
    <>
      <ul
        ref={chips}
        aria-label='Filters applied'
        className='group/flow relative isolate flex min-w-0 flex-wrap items-center gap-1.5 empty:hidden'
      >
        {applied.map((entry) => (
          <li
            key={entry.key}
            data-flow-key={entry.key}
            className={cn(chipClassName, chipFlowClassName, chipLeavingClassName, 'ps-2')}
          >
            <span className='min-w-0 wrap-anywhere'>{entry.label}</span>
            <ButtonPrimitive
              className={chipRemoveClassName}
              aria-label={`Remove ${entry.label}`}
              onClick={(event) => {
                const chip = event.currentTarget.closest('li')
                if (chip) onRemove(entry.key, chip)
              }}
            >
              <ChipRemoveIcon />
            </ButtonPrimitive>
          </li>
        ))}
      </ul>
      {applied.length > 1 ? (
        <Button
          variant='ghost'
          size='xs'
          className='text-muted-foreground'
          onClick={onClear}
        >
          Clear all
        </Button>
      ) : null}
    </>
  )
}

/** The icon for filtering, on a Filter button. */
function FilterIcon() {
  return (
    <IconPlaceholder
      lucide='ListFilterIcon'
      tabler='IconFilter'
      hugeicons='FilterHorizontalIcon'
      phosphor='FunnelSimpleIcon'
      remixicon='RiFilter3Line'
      aria-hidden
    />
  )
}

export { type Applied, AppliedFilters, FilterIcon }
