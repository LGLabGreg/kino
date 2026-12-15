'use client'

import { AnimatedNumber } from '@/registry/components/kino/animated-number'
import { Badge } from '@/registry/components/kino/badge'
import { Button, buttonVariants } from '@/registry/components/kino/button'
import {
  type PricingBilling,
  type PricingPlan,
  savingPercent,
  yearlyTotal,
} from '@/registry/components/kino/pricing/pricing-model'
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/registry/components/kino/segmented-control'
import { TableHead } from '@/registry/components/kino/table'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import { formatAmount, moneyFormat } from '@/registry/lib/money'
import type { SectionHeadingLevel } from '@/registry/lib/section-heading'
import { Swap } from '@/registry/lib/swap'
import { type ComponentProps, createContext, type MouseEvent, use } from 'react'

import { cn } from '@/lib/utils'

/*
 * What every arrangement of the Pricing block shares: the billing switch,
 * a plan's price that rolls to its new amount, its button, its features,
 * and a value in the comparison.
 */

type PricingHeading = SectionHeadingLevel

interface PricingChoice {
  plan: string
  billing: PricingBilling
}

interface PricingContextValue {
  plans: PricingPlan[]
  billing: PricingBilling
  setBilling: (billing: PricingBilling, details: BillingChangeDetails) => void
  /** The plan the person is on, if they are signed in. */
  current?: string
  locale: Intl.LocalesArgument
  currency: string
  onChoose?: (choice: PricingChoice, event: MouseEvent<HTMLElement>) => void
}

/** What a change of billing comes with: the Segmented control's change details. */
type BillingChangeDetails = Parameters<
  NonNullable<ComponentProps<typeof SegmentedControl>['onValueChange']>
>[1]

const PricingContext = createContext<PricingContextValue | null>(null)

function usePricing() {
  const context = use(PricingContext)
  if (!context) throw new Error('A Pricing part must be inside Pricing.')
  return context
}

/** Monthly or yearly, with what the year saves on the yearly side. */
function PricingBillingSwitch({ className }: { className?: string }) {
  const { plans, billing, setBilling } = usePricing()
  const { most, same } = savingPercent(plans)
  return (
    <SegmentedControl
      aria-label='Billing period'
      value={billing}
      onValueChange={(next, details) => setBilling(next as PricingBilling, details)}
      className={className}
    >
      <SegmentedControlItem value='monthly'>Monthly</SegmentedControlItem>
      <SegmentedControlItem value='yearly'>
        Yearly
        {/* A space the row doesn't draw, so an agent reads "Yearly Save 20%". */}
        {most > 0 ? ' ' : null}
        {most > 0 ? (
          <Badge variant='secondary'>
            {/* Shorter in a column as narrow as a small phone, so the switch fits it; read in full. */}
            <span className='@max-xs:sr-only'>
              {same ? `Save ${most}%` : `Save up to ${most}%`}
            </span>
            <span aria-hidden className='@xs:hidden'>
              {same ? `−${most}%` : `Up to −${most}%`}
            </span>
          </Badge>
        ) : null}
      </SegmentedControlItem>
    </SegmentedControl>
  )
}

/**
 * What the plan costs a month, rolling to the new amount when the billing
 * changes: large on its card, smaller and centred in the comparison's header.
 */
function PlanPrice({
  plan,
  size = 'default',
  className,
}: {
  plan: PricingPlan
  size?: 'default' | 'sm'
  className?: string
}) {
  const { billing, locale, currency } = usePricing()
  const free = plan.price.monthly === 0
  const total = yearlyTotal(plan, currency)
  const money = formatAmount(total, currency, 'when-needed', locale)
  const small = size === 'sm'
  // As text, so the line rolls when it changes.
  const billed =
    plan.note ??
    (free
      ? 'Free forever'
      : billing === 'monthly'
        ? 'Billed monthly'
        : plan.per
          ? `${money} per ${plan.per}, billed yearly`
          : `${money} billed yearly`)
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col',
        small ? 'items-center gap-0.5 text-center' : 'gap-1',
        className,
      )}
    >
      <PlanPriceAmount plan={plan} size={size} />
      <p
        className={cn(
          'text-muted-foreground flex max-w-full min-w-0',
          small ? 'justify-center text-xs' : 'text-sm',
        )}
      >
        {/* Its words keep their own direction, so `$96 per member` reads the same way round right to left. */}
        <Swap roll align={small ? 'center' : 'start'}>
          <bdi>{billed}</bdi>
        </Swap>
      </p>
    </div>
  )
}

/** The amount a month alone, without the billed line under it, for a card that says how it is billed elsewhere. */
function PlanPriceAmount({
  plan,
  size = 'default',
  className,
}: {
  plan: PricingPlan
  size?: 'default' | 'sm'
  className?: string
}) {
  const { billing, locale, currency } = usePricing()
  const amount = plan.price[billing]
  const free = plan.price.monthly === 0
  const small = size === 'sm'
  return (
    <p
      className={cn(
        'flex min-w-0 flex-wrap items-baseline gap-x-1.5',
        small && 'justify-center',
        className,
      )}
    >
      <AnimatedNumber
        value={amount}
        locale={locale}
        format={moneyFormat(currency, amount, 'when-needed')}
        className={cn(
          'text-foreground font-medium tracking-tight',
          small ? 'text-2xl' : 'text-4xl',
        )}
      />
      {free ? null : (
        <span className={cn('text-muted-foreground', small ? 'text-xs' : 'text-sm')}>
          {plan.per ? `per ${plan.per} a month` : 'a month'}
        </span>
      )}
    </p>
  )
}

/** The plan's button: its link, or the plan the person is already on. */
function PlanAction({
  plan,
  emphasis,
  size = 'default',
  className,
  onClick,
  ...props
}: Omit<ComponentProps<'a'>, 'href' | 'children' | 'className'> & {
  plan: Pick<PricingPlan, 'value' | 'action'>
  /** The plan you recommend, in the primary colour; the rest are outlined. */
  emphasis: boolean
  size?: 'default' | 'sm'
  className?: string
}) {
  const { billing, current, onChoose } = usePricing()
  if (current === plan.value) {
    return (
      <Button variant='outline' size={size} disabled className={cn('w-full', className)}>
        Current plan
      </Button>
    )
  }
  return (
    // A link in a Button's look, as it goes to another page.
    <a
      {...props}
      href={plan.action.href}
      onClick={(event) => {
        onClick?.(event)
        onChoose?.({ plan: plan.value, billing }, event)
      }}
      className={cn(
        buttonVariants({ variant: emphasis ? 'default' : 'outline', size }),
        'w-full',
        className,
      )}
    >
      {plan.action.label}
    </a>
  )
}

const CheckMark = (props: { className?: string }) => (
  <IconPlaceholder
    lucide='CheckIcon'
    tabler='IconCheck'
    hugeicons='Tick02Icon'
    phosphor='CheckIcon'
    remixicon='RiCheckLine'
    aria-hidden
    {...props}
  />
)

/** What the plan is for, a line each, under the line that leads them. */
function PlanFeatures({
  plan,
  className,
}: {
  plan: Pick<PricingPlan, 'featuresTitle' | 'features'>
  className?: string
}) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-3 text-sm', className)}>
      {plan.featuresTitle ? <p className='font-medium'>{plan.featuresTitle}</p> : null}
      <ul className='flex flex-col gap-2'>
        {plan.features.map((feature) => (
          <li key={feature} className='flex min-w-0 gap-2'>
            <CheckMark className='text-muted-foreground mt-0.5 size-4 shrink-0' />
            <span className='min-w-0 text-pretty'>
              <bdi>{feature}</bdi>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A value in the comparison: included and not as a mark with words for screen readers, or the value. */
function FeatureValue({ value }: { value: boolean | string | undefined }) {
  // Its own direction, so `250 MB` reads the same way round in a page that runs right to left.
  if (typeof value === 'string')
    return (
      <span dir='auto' className='tabular-nums'>
        {value}
      </span>
    )
  return value ? (
    <span className='inline-flex align-middle'>
      <CheckMark className='size-4' />
      <span className='sr-only'>Included</span>
    </span>
  ) : (
    <span className='text-muted-foreground inline-flex align-middle'>
      <IconPlaceholder
        lucide='MinusIcon'
        tabler='IconMinus'
        hugeicons='MinusSignIcon'
        phosphor='MinusIcon'
        remixicon='RiSubtractLine'
        aria-hidden
        className='size-4'
      />
      <span className='sr-only'>Not included</span>
    </span>
  )
}

/** A group's title in the comparison: the heading of the rows under it, set apart above them. */
function FeatureGroupHead({
  className,
  ...props
}: Omit<ComponentProps<typeof TableHead>, 'scope'>) {
  return (
    <TableHead
      scope='rowgroup'
      className={cn(
        'text-foreground h-auto pt-8 pb-3 align-bottom text-sm font-medium whitespace-normal',
        className,
      )}
      {...props}
    />
  )
}

/** A feature's name in the comparison: the heading of its row. */
function FeatureHead({
  className,
  ...props
}: Omit<ComponentProps<typeof TableHead>, 'scope'>) {
  return (
    <TableHead
      scope='row'
      className={cn('font-normal whitespace-normal', className)}
      {...props}
    />
  )
}

export {
  FeatureGroupHead,
  FeatureHead,
  FeatureValue,
  PlanAction,
  PlanFeatures,
  PlanPrice,
  PlanPriceAmount,
  PricingBillingSwitch,
  PricingContext,
  usePricing,
  type BillingChangeDetails,
  type PricingChoice,
  type PricingContextValue,
  type PricingHeading,
}
