'use client'

import { Button } from '@/registry/components/kino/button'
import { Collapsible, CollapsiblePanel } from '@/registry/components/kino/collapsible'
import type { Consent } from '@/registry/lib/consent'
import {
  CookieConsentCategories,
  CookieConsentDescription,
  cookieConsentAnswersClassName,
  cookieConsentFloatClassName,
  cookieConsentFocusClassName,
  cookieConsentPresenceClassName,
  type CookieConsentText,
  defaultText,
  useCookieConsent,
} from '@/registry/lib/cookie-consent-parts'
import { panelTitleClassName } from '@/registry/lib/panel'
import { type ComponentProps, useId, useRef } from 'react'

import { cn } from '@/lib/utils'

/*
 * A card in a corner of the page that asks about cookies: Customise, Reject
 * all and Accept all, as easy as each other. Customise grows the card in
 * place into a switch for each category, and turns into Save choices. The
 * page gives it a box with its className, such as the window less a gap on
 * each side, above everything else: the card sits at the box's foot, never
 * grows past it, and lets the pointer through round it.
 *
 *   <CookieConsent consent={consent} policyHref='/cookies' className={box} />
 */

interface CookieConsentProps<Id extends string>
  extends Omit<ComponentProps<'div'>, 'title'>, CookieConsentText {
  consent: Consent<Id>
}

function CookieConsent<Id extends string>({
  consent,
  title = defaultText.title,
  description = defaultText.description,
  policyHref,
  className,
  ...props
}: CookieConsentProps<Id>) {
  const surfaceRef = useRef<HTMLElement>(null)
  const model = useCookieConsent(consent, surfaceRef)
  const titleId = useId()
  // Reject all and Accept all weigh the same; once the switches show, Save choices leads.
  const answerVariant = model.customising ? 'outline' : 'default'
  if (!model.ready) return null
  return (
    <div
      data-slot='cookie-consent'
      className={cn(
        '@container/cookie-consent pointer-events-none flex w-full max-w-sm flex-col justify-end',
        className,
      )}
      {...props}
    >
      <section
        ref={surfaceRef}
        aria-labelledby={titleId}
        tabIndex={-1}
        data-closed={model.shown ? undefined : ''}
        inert={!model.shown}
        className={cn(
          cookieConsentPresenceClassName,
          cookieConsentFocusClassName,
          cookieConsentFloatClassName,
          'bg-popover text-popover-foreground pointer-events-auto rounded-(--surface-radius) border shadow-lg',
        )}
      >
        {/* The padding is inside what scrolls, so the answers stick to its foot. */}
        <div className='flex flex-col p-(--surface-padding)'>
          <h2 id={titleId} className={panelTitleClassName}>
            {title}
          </h2>
          <CookieConsentDescription
            className='mt-1'
            description={description}
            policyHref={policyHref}
          />
          {/* The Customise button opens it, so an agent presses that, as a person does. */}
          <Collapsible
            open={model.customising}
            disabled
            role='group'
            aria-label='Cookie categories'
          >
            <CollapsiblePanel inset='none'>
              <CookieConsentCategories model={model} />
            </CollapsiblePanel>
          </Collapsible>
          <div
            className={cn(cookieConsentAnswersClassName, '@xs/cookie-consent:flex-row')}
          >
            <Button
              variant={model.customising ? 'default' : 'ghost'}
              className='@xs/cookie-consent:me-auto'
              onClick={model.customiseOrSave}
            >
              {model.customising ? 'Save choices' : 'Customise'}
            </Button>
            <Button variant={answerVariant} onClick={model.rejectAll}>
              Reject all
            </Button>
            <Button variant={answerVariant} onClick={model.acceptAll}>
              Accept all
            </Button>
          </div>
        </div>
      </section>
    </div>
  )
}

export { CookieConsent }

export type { CookieConsentProps }
