'use client'

import { buttonVariants } from '@/registry/components/kino/button'
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/registry/components/kino/drawer'
import { IconTile } from '@/registry/components/kino/icon-tile'
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuImage,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuPreview,
  NavigationMenuTrigger,
} from '@/registry/components/kino/navigation-menu'
import { IconPlaceholder } from '@/registry/icons/icon-placeholder'
import { pageColumnClassName } from '@/registry/lib/hero-parts'
import {
  faintSunkColorClassName,
  rowLitClassName,
  rowTintPaintClassName,
  tintedRowTextClassName,
} from '@/registry/lib/highlight'
import { rowPictureFrameClassName } from '@/registry/lib/list-rows'
import { withoutTransition } from '@/registry/lib/resize'
import { scrollerOf } from '@/registry/lib/scroll'
import { Button as ButtonPrimitive } from '@ui-sdk/react/button'
import {
  type ComponentProps,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react'

import { cn } from '@/lib/utils'

/*
 * What the Site header blocks share: the links they take, the row of menus a
 * wide screen shows, the sheet a phone opens instead, the button that opens it
 * and the way a header follows the page's scroll.
 */

/** A page the header links to. */
interface SiteHeaderLink {
  label: string
  href: string
  /** A line under the label, in a section's panel. */
  description?: string
  /** An icon beside the label, in a section's panel and the phone's menu. */
  icon?: ReactNode
  /** The page the visitor is on: marked for them and for screen readers. */
  current?: boolean
}

/** A photo, at the size it was made, which sets its shape before it loads. */
interface SiteHeaderPicture {
  src: string
  width: number
  height: number
}

/** A page the header links to with a photo of it, such as a category of a shop: the photo takes the icon's place. */
interface SiteHeaderPictureLink extends Omit<SiteHeaderLink, 'icon'> {
  picture: SiteHeaderPicture
}

/** A product a menu shows: its photo, its name and its price. */
interface SiteHeaderProduct {
  label: string
  href: string
  picture: SiteHeaderPicture
  /** As the shop writes its prices, such as Kino's `Price`. */
  price: ReactNode
  current?: boolean
}

/**
 * A group of links that opens as a panel, such as Product. What it holds
 * decides how it draws:
 *
 * - `links`, the default: each link with its icon and line, and a feature
 *   card beside them;
 * - `pictures`: the links, and beside them the photo of the one the
 *   pointer or focus is on, such as a shop's categories;
 * - `products`: a link to them all, then the first four products in a row,
 *   each as a photo with its name and price, such as what's new; the rest
 *   are behind the link.
 */
type SiteHeaderSection =
  | {
      kind?: 'links'
      label: string
      links: SiteHeaderLink[]
      /** A card beside the links in the panel, such as what's new: a `NavigationMenuLink`. */
      feature?: ReactNode
    }
  | { kind: 'pictures'; label: string; links: SiteHeaderPictureLink[] }
  | {
      kind: 'products'
      label: string
      /** The page that lists them all, first in the panel and on a phone: its description says how many. */
      all: Omit<SiteHeaderLink, 'icon'>
      products: [SiteHeaderProduct, ...SiteHeaderProduct[]]
    }

type SiteHeaderItem = SiteHeaderLink | SiteHeaderSection

/** What every Site header block takes. */
interface SiteHeaderProps extends Omit<ComponentProps<'header'>, 'children'> {
  /** A link to the home page, around the logo. */
  logo: ReactNode
  items: SiteHeaderItem[]
  /** Links in a Button's look, such as Sign in and Get started: the main one last. */
  actions?: ReactNode
  /** The navigation's name for screen readers. */
  label?: string
}

function isSection(item: SiteHeaderItem): item is SiteHeaderSection {
  return !('href' in item)
}

/** The products a section shows: one row of four at most, so its panel never covers the page; the rest are behind its link to them all. */
function shownProducts(products: SiteHeaderProduct[]) {
  return products.slice(0, 4)
}

/** How many columns a section's panel lays its links or products in. */
function sectionColumns(section: SiteHeaderSection): number {
  switch (section.kind) {
    case 'products':
      return shownProducts(section.products).length
    case 'pictures':
    case 'links':
    case undefined:
      return section.links.length >= 4 ? 2 : 1
  }
}

/** The header's column: the Hero's, so their edges line up. */
const siteHeaderColumnClassName = pageColumnClassName

/*
 * Each part's room: the actions show from 36rem, where they fit beside the
 * logo and the menu's button, and the menus from 48rem, where four short
 * ones fit, unless `useHeaderFit` finds they don't: then they step out of
 * the row, kept measurable but unseen, and the phone's menu holds them.
 */
const siteHeaderNavClassName =
  'hidden @3xl/site-header:flex group-data-crowded/header:invisible group-data-crowded/header:absolute'
const siteHeaderActionsClassName =
  'hidden items-center gap-2 @xl/site-header:flex [&>*]:shrink-0'
const siteHeaderMenuClassName = '@3xl/site-header:group-not-data-crowded/header:hidden'

/** A photo the size of an Icon tile, in a phone's row. */
function SiteHeaderThumbnail({ picture }: { picture: SiteHeaderPicture }) {
  return (
    <span
      data-site-header-thumbnail=''
      className={cn(
        rowPictureFrameClassName,
        // Its row's corner less the row's padding, so the two curves follow each other, never square.
        'aspect-4/5 w-(--control-height) rounded-[max(0.25rem,calc(var(--control-radius-capped)-var(--control-padding)))]',
      )}
    >
      {/* oxlint-disable-next-line next/no-img-element -- a registry part works in any React project, not only Next.js. */}
      <img
        src={picture.src}
        width={picture.width}
        height={picture.height}
        alt=''
        loading='lazy'
        decoding='async'
        draggable={false}
        className='size-full object-cover'
      />
    </span>
  )
}

/**
 * A row of a section, in its panel and on a phone: what leads it (an Icon
 * tile, a photo or nothing), its label and the line under it, such as a
 * product's price. Every kind of section fills it.
 */
interface SiteHeaderRow {
  href: string
  current?: boolean
  label: string
  /** The line under the label, such as a product's price. */
  description?: ReactNode
  lead?: ReactNode
}

function SiteHeaderRowBody({ row }: { row: SiteHeaderRow }) {
  return (
    <>
      {row.lead}
      <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
        <span className='leading-snug font-medium'>{row.label}</span>
        {row.description ? (
          <span className='text-muted-foreground text-[0.8125rem] leading-snug text-pretty tabular-nums'>
            {row.description}
          </span>
        ) : null}
      </span>
    </>
  )
}

/** A plain link's row: its icon in an Icon tile. */
function linkRow(link: SiteHeaderLink): SiteHeaderRow {
  return {
    href: link.href,
    current: link.current,
    label: link.label,
    description: link.description,
    lead: link.icon ? <IconTile size='md'>{link.icon}</IconTile> : undefined,
  }
}

/** A link in a section's panel; with a `preview`, the photo beside the list shows it while the link is under the pointer. */
function PanelLink({
  row,
  preview,
}: {
  row: SiteHeaderRow
  preview?: SiteHeaderPicture
}) {
  return (
    <NavigationMenuLink
      href={row.href}
      current={row.current}
      preview={
        preview ? (
          <NavigationMenuImage
            src={preview.src}
            width={preview.width}
            height={preview.height}
          />
        ) : undefined
      }
      className='flex-row items-start gap-3'
    >
      <SiteHeaderRowBody row={row} />
    </NavigationMenuLink>
  )
}

function ArrowIcon() {
  return (
    <IconPlaceholder
      lucide='ArrowRightIcon'
      tabler='IconArrowRight'
      hugeicons='ArrowRight02Icon'
      phosphor='ArrowRightIcon'
      remixicon='RiArrowRightLine'
      aria-hidden
      className='ms-auto size-4 shrink-0 self-center [scale:var(--dir)_1]'
    />
  )
}

/** The link to every product a section shows, first in its panel: its label, how many, and an arrow. */
function PanelAllLink({ link }: { link: Omit<SiteHeaderLink, 'icon'> }) {
  return (
    <NavigationMenuLink
      href={link.href}
      current={link.current}
      className='flex-row items-baseline gap-3'
    >
      <span className='leading-snug font-medium'>{link.label}</span>
      {link.description ? (
        <span className='text-muted-foreground text-[0.8125rem] leading-snug'>
          {link.description}
        </span>
      ) : null}
      <ArrowIcon />
    </NavigationMenuLink>
  )
}

/** A product in a section's panel: its photo, which settles as the highlight reaches it, its name and its price. */
function PanelProduct({ product }: { product: SiteHeaderProduct }) {
  return (
    <NavigationMenuLink href={product.href} current={product.current} className='gap-3'>
      <span
        className={cn(rowPictureFrameClassName, 'aspect-4/5 rounded-(--item-radius)')}
      >
        <NavigationMenuImage
          src={product.picture.src}
          width={product.picture.width}
          height={product.picture.height}
        />
      </span>
      <span className='flex min-w-0 flex-col gap-0.5'>
        <span className='leading-snug font-medium text-pretty'>{product.label}</span>
        <span className='text-muted-foreground text-[0.8125rem] leading-snug tabular-nums'>
          {product.price}
        </span>
      </span>
    </NavigationMenuLink>
  )
}

/** A products panel's width and columns, by how many it shows side by side. */
const productsPanelClassName = ['w-60', 'w-[24rem]', 'w-[35rem]', 'w-[46rem]']
const productsGridClassName = ['grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-4']

/** A section's panel. Its links are in the page from the start, hidden, so search engines find them. */
function SectionContent({
  className,
  children,
}: {
  className: string
  children: ReactNode
}) {
  return (
    <NavigationMenuContent keepMounted className={className}>
      {children}
    </NavigationMenuContent>
  )
}

/**
 * A panel of links in one column, or two once there are four, with `aside`
 * beside them in a column of its own once the panel has the room.
 */
function LinksPanel({
  columns,
  links,
  aside,
  asideClassName,
}: {
  columns: number
  links: { row: SiteHeaderRow; preview?: SiteHeaderPicture }[]
  aside?: ReactNode
  /** The grid's columns once `aside` has the room. */
  asideClassName?: string
}) {
  const twoColumns = columns === 2
  return (
    <SectionContent
      className={cn(
        '@container',
        aside
          ? twoColumns
            ? 'w-[48rem]'
            : 'w-[34rem]'
          : twoColumns
            ? 'w-[36rem]'
            : 'w-80',
      )}
    >
      <div className={cn('grid gap-2', aside ? asideClassName : undefined)}>
        <div
          className={cn('grid content-start gap-0.5', twoColumns && '@md:grid-cols-2')}
        >
          {links.map(({ row, preview }) => (
            <PanelLink key={row.href} row={row} preview={preview} />
          ))}
        </div>
        {aside}
      </div>
    </SectionContent>
  )
}

/**
 * A section's panel, drawn by its kind: its links with its feature beside
 * them; its links with the photo of the one under the pointer beside them;
 * or a link to every product, then the products side by side.
 */
function SectionPanel({ section }: { section: SiteHeaderSection }) {
  const columns = sectionColumns(section)
  switch (section.kind) {
    case 'products':
      return (
        <SectionContent className={productsPanelClassName[columns - 1]}>
          <div className='grid gap-1'>
            <PanelAllLink link={section.all} />
            <div className={cn('grid gap-1', productsGridClassName[columns - 1])}>
              {shownProducts(section.products).map((product) => (
                <PanelProduct key={product.href} product={product} />
              ))}
            </div>
          </div>
        </SectionContent>
      )
    case 'pictures':
      return (
        <LinksPanel
          columns={columns}
          links={section.links.map((link) => ({
            row: { ...link, lead: undefined },
            preview: link.picture,
          }))}
          aside={
            <NavigationMenuPreview className='hidden min-h-48 self-stretch @lg:block' />
          }
          asideClassName='@lg:grid-cols-[1fr_15rem]'
        />
      )
    case 'links':
    case undefined:
      return (
        <LinksPanel
          columns={columns}
          links={section.links.map((link) => ({ row: linkRow(link) }))}
          aside={section.feature}
          asideClassName='@lg:grid-cols-[1fr_13rem]'
        />
      )
  }
}

/** The row of menus a wide screen shows: a section opens its panel, a link goes straight to its page. */
function SiteHeaderNav({
  items,
  label,
  className,
}: {
  items: SiteHeaderItem[]
  label: string
  className?: string
}) {
  return (
    <NavigationMenu aria-label={label} className={className}>
      <NavigationMenuList>
        {items.map((item) =>
          isSection(item) ? (
            <NavigationMenuItem key={item.label}>
              <NavigationMenuTrigger>{item.label}</NavigationMenuTrigger>
              <SectionPanel section={item} />
            </NavigationMenuItem>
          ) : (
            <NavigationMenuItem key={item.href}>
              <NavigationMenuLink href={item.href} current={item.current}>
                {item.label}
              </NavigationMenuLink>
            </NavigationMenuItem>
          ),
        )}
      </NavigationMenuList>
    </NavigationMenu>
  )
}

/**
 * Three lines that fold into a cross while the menu its button opens is
 * open: the outer two close onto the middle as it fades, then turn into a
 * cross, and turn back before they part again.
 */
function MenuToggleIcon({ className }: { className?: string }) {
  // The lines meet in the first part of the morph and turn in the rest.
  const slide =
    'transition-[transform] duration-[calc(var(--motion-morph-duration)*0.5)] ease-(--motion-morph-fade-easing) group-not-aria-expanded/menu:delay-[calc(var(--motion-morph-duration)*0.4)] motion-reduce:transition-none'
  const turn =
    '[transform-box:fill-box] origin-center transition-[transform] duration-(--motion-morph-duration) ease-(--motion-morph-easing) group-aria-expanded/menu:delay-[calc(var(--motion-morph-duration)*0.4)] motion-reduce:transition-none'
  return (
    <svg
      aria-hidden
      viewBox='0 0 16 16'
      fill='none'
      stroke='currentColor'
      strokeWidth='1.5'
      strokeLinecap='round'
      data-slot='site-header-menu-icon'
      className={cn('size-4', className)}
    >
      <g className={cn(slide, 'group-aria-expanded/menu:[transform:translateY(4px)]')}>
        <path
          d='M2.5 4h11'
          className={cn(turn, 'group-aria-expanded/menu:[transform:rotate(45deg)]')}
        />
      </g>
      <path
        d='M2.5 8h11'
        className='transition-opacity duration-[calc(var(--motion-morph-duration)*0.5)] ease-(--motion-morph-fade-easing) group-aria-expanded/menu:opacity-0'
      />
      <g className={cn(slide, 'group-aria-expanded/menu:[transform:translateY(-4px)]')}>
        <path
          d='M2.5 12h11'
          className={cn(turn, 'group-aria-expanded/menu:[transform:rotate(-45deg)]')}
        />
      </g>
    </svg>
  )
}

/** The look of the button that opens the phone's menu. */
const menuButtonClassName = cn(
  buttonVariants({ variant: 'ghost', size: 'icon' }),
  'group/menu',
)

/** A row that lights under the pointer, and sinks while it is the current page. */
const rowClassName = cn(
  rowLitClassName,
  rowTintPaintClassName,
  faintSunkColorClassName,
  tintedRowTextClassName,
  'aria-[current=page]:bg-(--sunk) focus-visible:ring-ring/50 focus-visible:ring-3 focus-visible:outline-hidden',
)

/** A row of the phone's menu: a link, or a section's trigger, as tall as a thumb needs. */
const phoneRowClassName = cn(
  rowClassName,
  'flex min-h-11 w-full items-center gap-3 rounded-(--control-radius-capped) px-(--control-padding) text-base font-medium forced-colors:aria-[current=page]:underline',
)

/** The actions at the foot of the phone's menu, each its width, the main one first. */
const phoneActionsClassName = 'flex flex-col-reverse gap-2 [&>*]:w-full'

/** One screen of the phone's menu: the list, or a section's links. It slides aside while the other shows. */
const screenClassName =
  'col-start-1 row-start-1 flex min-w-0 flex-col transition-[opacity,translate] duration-(--motion-layout-duration) ease-[var(--motion-layout-fade-easing),var(--motion-layout-easing)] motion-reduce:transition-opacity'

function ChevronIcon({ back = false }: { back?: boolean }) {
  return back ? (
    <IconPlaceholder
      lucide='ChevronLeftIcon'
      tabler='IconChevronLeft'
      hugeicons='ArrowLeft01Icon'
      phosphor='CaretLeftIcon'
      remixicon='RiArrowLeftSLine'
      aria-hidden
      className='size-4 shrink-0 [scale:var(--dir)_1]'
    />
  ) : (
    <IconPlaceholder
      lucide='ChevronRightIcon'
      tabler='IconChevronRight'
      hugeicons='ArrowRight01Icon'
      phosphor='CaretRightIcon'
      remixicon='RiArrowRightSLine'
      aria-hidden
      className='text-muted-foreground ms-auto size-4 shrink-0 [scale:var(--dir)_1]'
    />
  )
}

/** A section's rows on a phone, in the panel's order, each photo leading its row and a product's price under its name. */
function phoneRows(section: SiteHeaderSection): SiteHeaderRow[] {
  switch (section.kind) {
    case 'products':
      return shownProducts(section.products).map((product) => ({
        href: product.href,
        current: product.current,
        label: product.label,
        description: product.price,
        lead: <SiteHeaderThumbnail picture={product.picture} />,
      }))
    case 'pictures':
      return section.links.map((link) => ({
        ...link,
        lead: <SiteHeaderThumbnail picture={link.picture} />,
      }))
    case 'links':
    case undefined:
      return section.links.map(linkRow)
  }
}

/**
 * The phone's menu, opened by a button in the header: a sheet from the side
 * holding the list of links and sections, with the logo at its top and the
 * actions at its foot, each the sheet's width, the main one first. A section slides in as a screen of its own, over the list as it
 * steps back, and Back slides it away again. Focus goes to Back as a section
 * opens and to its row as it closes. Following a link closes the sheet.
 */
function SiteHeaderPhoneMenu({
  logo,
  items,
  actions,
  label,
}: {
  logo: ReactNode
  items: SiteHeaderItem[]
  actions?: ReactNode
  label: string
}) {
  const [open, setOpen] = useState(false)
  // The section on screen, and the last one shown, which stays drawn as it slides away.
  const [section, setSection] = useState<string | null>(null)
  const [drawn, setDrawn] = useState<string | null>(null)
  const back = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const moved = useRef(false)

  useEffect(() => {
    if (!moved.current) return
    moved.current = false
    if (section) back.current?.focus()
    else
      list.current
        ?.querySelector<HTMLElement>(`[data-section="${CSS.escape(drawn ?? '')}"]`)
        ?.focus()
  }, [section, drawn])

  const go = (to: string | null) => {
    moved.current = true
    if (to) setDrawn(to)
    setSection(to)
  }
  const close = () => setOpen(false)
  const shown = items.find((item) => isSection(item) && item.label === drawn)

  return (
    <Drawer
      side='end'
      open={open}
      onOpenChange={(next) => {
        // Opened again, it starts from the list.
        if (next) setSection(null)
        setOpen(next)
      }}
    >
      <DrawerTrigger aria-label='Menu' className={menuButtonClassName}>
        <MenuToggleIcon />
      </DrawerTrigger>
      <DrawerContent
        className='w-[min(24rem,calc(100%-(--spacing(12))))]'
        // Any link in it closes it, the logo and the actions too, so it never stays over the page it opened.
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest('a[href]')) close()
        }}
      >
        <DrawerHeader className='border-b border-line'>
          {/* The logo where the header showed it; the title names the sheet for screen readers. */}
          <DrawerTitle className='sr-only'>Menu</DrawerTitle>
          {logo}
        </DrawerHeader>
        <DrawerBody className='p-0'>
          <nav aria-label={label} className='grid overflow-x-clip p-(--surface-padding)'>
            <div
              ref={list}
              inert={section !== null}
              data-hidden={section !== null ? '' : undefined}
              className={cn(
                screenClassName,
                'data-hidden:translate-x-[calc(var(--dir)*var(--site-header-recede,25%)*-1)] data-hidden:opacity-0',
              )}
            >
              <ul className='flex flex-col'>
                {items.map((item) => (
                  <li key={item.label} className='border-b border-line last:border-b-0'>
                    {isSection(item) ? (
                      <ButtonPrimitive
                        data-section={item.label}
                        onClick={() => go(item.label)}
                        className={phoneRowClassName}
                      >
                        {item.label}
                        <ChevronIcon />
                      </ButtonPrimitive>
                    ) : (
                      <a
                        href={item.href}
                        aria-current={item.current ? 'page' : undefined}
                        className={phoneRowClassName}
                      >
                        {item.label}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <div
              inert={section === null}
              data-hidden={section === null ? '' : undefined}
              className={cn(
                screenClassName,
                'gap-2 data-hidden:translate-x-[calc(var(--dir)*100%)] data-hidden:opacity-0',
              )}
            >
              <ButtonPrimitive
                ref={back}
                onClick={() => go(null)}
                className={cn(
                  phoneRowClassName,
                  'text-muted-foreground hover:text-foreground w-fit gap-1.5 text-sm',
                )}
              >
                <ChevronIcon back />
                Back
              </ButtonPrimitive>
              {shown && isSection(shown) ? (
                <>
                  <div className='flex items-baseline justify-between gap-3 px-(--control-padding)'>
                    <h3 className='text-lg font-medium'>{shown.label}</h3>
                    {shown.kind === 'products' ? (
                      <a
                        href={shown.all.href}
                        aria-current={shown.all.current ? 'page' : undefined}
                        className='focus-visible:ring-ring/50 text-muted-foreground hover:text-foreground flex items-center gap-1.5 rounded-(--control-radius-capped) text-sm font-medium transition-colors duration-(--motion-press-duration) ease-(--motion-press-fade-easing) focus-visible:ring-3 focus-visible:outline-hidden'
                      >
                        {shown.all.label}
                        <ArrowIcon />
                      </a>
                    ) : null}
                  </div>
                  <ul className='flex flex-col gap-1'>
                    {phoneRows(shown).map((row) => (
                      <li key={row.href}>
                        <a
                          href={row.href}
                          aria-current={row.current ? 'page' : undefined}
                          className={cn(
                            rowClassName,
                            'flex items-start gap-3 rounded-(--control-radius-capped) p-(--control-padding) has-data-site-header-thumbnail:items-center',
                          )}
                        >
                          <SiteHeaderRowBody row={row} />
                        </a>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </div>
          </nav>
        </DrawerBody>
        {actions ? (
          <DrawerFooter className={phoneActionsClassName}>{actions}</DrawerFooter>
        ) : null}
      </DrawerContent>
    </Drawer>
  )
}

/**
 * Whether a header's parts fit side by side in its row: the logo, the menus
 * and the actions, `gap` apart, in `row` pixels. A part with nothing in it,
 * such as actions hidden on a narrow screen, takes no gap.
 */
function headerFits({
  row,
  start,
  nav,
  actions,
  gap,
}: {
  row: number
  start: number
  nav: number
  actions: number
  gap: number
}) {
  const parts = [start, nav, actions].filter((width) => width > 0)
  return parts.reduce((sum, width) => sum + width, 0) + gap * (parts.length - 1) <= row
}

/**
 * Marks the header `data-crowded` while its menus don't fit beside the logo
 * and the actions, such as long labels in a narrow window, so the phone's
 * menu holds them instead. The menus stay measurable while they are out of
 * the row, so it knows when they fit again. The row is the logo's parent,
 * the part marked `data-site-header-part='start'`.
 */
function useHeaderFit(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const header = ref.current
    const start = header?.querySelector<HTMLElement>('[data-site-header-part=start]')
    const nav = header?.querySelector<HTMLElement>('[data-slot=navigation-menu]')
    const actions = header?.querySelector<HTMLElement>('[data-site-header-part=actions]')
    const row = start?.parentElement
    if (!header || !start || !nav || !row) return
    const measure = () => {
      const style = getComputedStyle(row)
      const fits =
        nav.offsetWidth === 0 ||
        headerFits({
          row:
            row.clientWidth -
            (Number.parseFloat(style.paddingInlineStart) || 0) -
            (Number.parseFloat(style.paddingInlineEnd) || 0),
          start: start.offsetWidth,
          nav: nav.offsetWidth,
          actions: actions?.offsetWidth ?? 0,
          gap: Number.parseFloat(style.columnGap) || 0,
        })
      header.toggleAttribute('data-crowded', !fits)
    }
    // Measured on the observer's first report, once the row is laid out.
    const observer = new ResizeObserver(measure)
    for (const each of [row, start, nav, actions]) if (each) observer.observe(each)
    return () => observer.disconnect()
  }, [ref])
}

/**
 * Whether a header that draws in is drawn in. It draws in as soon as the page
 * scrolls, even under the pointer, or a scroll there shows a wide bar until
 * the pointer leaves. Back at the top it stays drawn in while the pointer is
 * on it, so nothing slides from under the pointer, and an open menu holds it
 * either way.
 */
function headerDrawn({
  drawn,
  scrolled,
  pointed,
  open,
}: {
  drawn: boolean
  scrolled: boolean
  pointed: boolean
  open: boolean
}): boolean {
  if (open) return drawn
  if (!scrolled && pointed) return drawn
  return scrolled
}

/** Where the page has scrolled to, as the header shows it. */
interface HeaderScroll {
  /** Past the top: the header shows its surface. */
  scrolled: boolean
  /** Moved out of the way, while the visitor reads on down. */
  hidden: boolean
}

/** How far the page moves one way before a hiding header follows it, in pixels. */
const HIDE_AFTER_PX = 8

/**
 * Where a header stands after the page scrolls from `from` to `to`. It shows
 * its surface once the page is past the top. With `hides`, it moves out of
 * the way once the page has scrolled past its height and on down by
 * `HIDE_AFTER_PX`, and comes back as soon as the page moves up by as much,
 * or reaches the top. `anchor` is where the page last turned.
 */
function headerScroll({
  previous,
  anchor,
  to,
  height,
  hides,
}: {
  previous: HeaderScroll
  anchor: number
  to: number
  height: number
  hides: boolean
}): { state: HeaderScroll; anchor: number } {
  const scrolled = to > 0
  if (!hides || to <= height) return { state: { scrolled, hidden: false }, anchor: to }
  const moved = to - anchor
  if (previous.hidden ? moved < -HIDE_AFTER_PX : moved > HIDE_AFTER_PX) {
    return { state: { scrolled, hidden: !previous.hidden }, anchor: to }
  }
  // Still going the same way: the turn point follows, so a turn counts from where it happens.
  const sameWay = previous.hidden ? moved > 0 : moved < 0
  return {
    state: { scrolled, hidden: previous.hidden },
    anchor: sameWay ? to : anchor,
  }
}

/**
 * Follows the scroll of the box the header sits in, or the page, and marks
 * the header `data-scrolled` past the top and, with `hides`, `data-hidden`
 * while it is out of the way. It writes the attributes itself, so nothing
 * renders as the page scrolls, and writes the first of them with no
 * transition, so a page loaded part way down shows its header settled.
 * A header that holds keyboard focus or an open menu never hides.
 *
 * With `draws`, it also marks `data-drawn` as it marks `data-scrolled`, but
 * holds it while a menu is open, and keeps it while the pointer is on the
 * header back at the top, so what moves on it never slides out from under
 * the pointer as it is about to be used.
 */
function useHeaderScroll(
  ref: RefObject<HTMLElement | null>,
  { hides = false, draws = false }: { hides?: boolean; draws?: boolean } = {},
) {
  useEffect(() => {
    const header = ref.current
    if (!header) return
    // The box that scrolls the header, or the page. One whose content arrives
    // later only scrolls later, so the first scroll from any box around the
    // header makes it the one followed.
    let box = scrollerOf(header)
    const position = () => (box ? box.scrollTop : window.scrollY)
    let state: HeaderScroll = { scrolled: false, hidden: false }
    let drawn = false
    let pointed = false
    let anchor = position()
    // A trigger says its popup is open.
    const open = () => header.querySelector('[aria-expanded=true]') !== null
    const write = () => {
      header.toggleAttribute('data-scrolled', state.scrolled)
      header.toggleAttribute('data-hidden', state.hidden)
      if (!draws) return
      drawn = headerDrawn({ drawn, scrolled: state.scrolled, pointed, open: open() })
      header.toggleAttribute('data-drawn', drawn)
    }
    const update = () => {
      const next = headerScroll({
        previous: state,
        anchor,
        to: Math.max(0, position()),
        height: header.offsetHeight,
        hides,
      })
      anchor = next.anchor
      // Focus from the keyboard only: a link clicked with a mouse keeps focus too.
      const busy = header.matches(':has(:focus-visible)') || open()
      state = busy ? { ...next.state, hidden: false } : next.state
      write()
    }
    // Focus coming in by keyboard brings a hidden header back.
    const reveal = (event: FocusEvent) => {
      if (!state.hidden || !(event.target instanceof Element)) return
      if (!event.target.matches(':focus-visible')) return
      state = { ...state, hidden: false }
      write()
    }
    const enter = () => (pointed = true)
    const leave = () => {
      pointed = false
      write()
    }
    // A menu that closes lets what it held catch up.
    const menus = new MutationObserver(write)
    const scroll = (event: Event) => {
      const from = event.target
      if (from instanceof HTMLElement) {
        if (from === header || !from.contains(header)) return
        box = from
      } else if (box) return
      update()
    }
    withoutTransition(header, update, { subtree: true })
    // Scroll events don't bubble, so they are caught on their way down.
    document.addEventListener('scroll', scroll, { capture: true, passive: true })
    header.addEventListener('focusin', reveal)
    if (draws) {
      header.addEventListener('pointerenter', enter)
      header.addEventListener('pointerleave', leave)
      menus.observe(header, { subtree: true, attributeFilter: ['aria-expanded'] })
    }
    return () => {
      document.removeEventListener('scroll', scroll, { capture: true })
      header.removeEventListener('focusin', reveal)
      header.removeEventListener('pointerenter', enter)
      header.removeEventListener('pointerleave', leave)
      menus.disconnect()
    }
  }, [ref, hides, draws])
}

export {
  headerDrawn,
  isSection,
  sectionColumns,
  headerFits,
  headerScroll,
  type HeaderScroll,
  siteHeaderActionsClassName,
  siteHeaderColumnClassName,
  siteHeaderMenuClassName,
  siteHeaderNavClassName,
  type SiteHeaderItem,
  type SiteHeaderLink,
  SiteHeaderNav,
  type SiteHeaderPicture,
  type SiteHeaderPictureLink,
  type SiteHeaderProduct,
  SiteHeaderPhoneMenu,
  type SiteHeaderProps,
  type SiteHeaderSection,
  useHeaderFit,
  useHeaderScroll,
}
