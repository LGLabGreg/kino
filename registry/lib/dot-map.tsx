'use client'

import { BeamField } from '@/registry/lib/beams'
import {
  dotsPath,
  LAND_GRID,
  type LatLng,
  landDots,
  type MapBounds,
  mapSize,
  type MapPoint,
  projectPoint,
  WORLD,
} from '@/registry/lib/geo'
import { type ComponentProps, useMemo } from 'react'

import { cn } from '@/lib/utils'

/*
 * A map of the world drawn as dots, with your places on it by latitude and
 * longitude and lines between them that draw in and pulse, on the beams lib.
 * The land is fixed data, so the map is right in the page's HTML at every
 * width, and it scales as one drawing. Mark each place your own way with a
 * `BeamSpot` whose `node` is its `id`; the map leaves a small clearing in the
 * dots around each one, so a mark sits where its place is with no dot under
 * it. The map is a picture, hidden from screen readers: say what it shows
 * beside it, such as in a list of the places.
 *
 *   <DotMap places={[{ id: 'london', lat: 51.5, lng: -0.13 }, { id: 'tokyo', lat: 35.68, lng: 139.69 }]} links={[{ id: 'tokyo', from: 'london', to: 'tokyo', flow: 'forward' }]}>
 *     <BeamSpot node='london'>…</BeamSpot>
 *   </DotMap>
 */

/** A place on the map: its `id`, which links and marks name, and where it is. */
interface MapPlace extends LatLng {
  id: string
}

function DotMap({
  places,
  bounds = WORLD,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof BeamField>, 'layout' | 'curve'> & {
  places: readonly MapPlace[]
  /** The part of the world to show, with every place inside it; the whole of it, but Antarctica, by default. */
  bounds?: MapBounds
}) {
  const { north, south, west, east } = bounds
  const where = places.map((place) => `${place.id} ${place.lat} ${place.lng}`).join('\n')
  const layout = useMemo(
    () => mapLayout(places, { north, south, west, east }),
    // Keyed on where the places are and what the map shows, never on the arrays, so places or bounds
    // written inline don't read the land again on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [where, north, south, west, east],
  )
  const land = useMemo(
    () => dotsPath(landOf({ north, south, west, east }, Object.values(layout.at))),
    [layout, north, south, west, east],
  )
  return (
    <BeamField
      data-slot='dot-map'
      // A map reads the same way round in any language, so it is held left to right.
      dir='ltr'
      layout={layout}
      curve='arc'
      className={cn(
        // Its lines are a step darker than its land, so they read across it, and a lit one darker still, so it leads.
        'isolate [--beam-line-lit:color-mix(in_oklch,var(--foreground)_70%,transparent)] [--beam-line:color-mix(in_oklch,var(--foreground)_22%,transparent)]',
        className,
      )}
      {...props}
    >
      <svg
        aria-hidden
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        preserveAspectRatio='none'
        className='pointer-events-none absolute inset-0 -z-10 size-full overflow-visible'
      >
        <path
          d={land}
          // A dot is a degree across, two fifths of the grid's step, and scales with the map, held
          // between 1.25px, under which a phone's map would lose its land, and 4px, past which a map of
          // part of the world draws its grid as blots.
          style={{ strokeWidth: `clamp(1.25px, ${round(100 / layout.width)}cqi, 4px)` }}
          className='fill-none [vector-effect:non-scaling-stroke] stroke-[color-mix(in_oklch,var(--foreground)_17%,transparent)] [stroke-linecap:round] forced-colors:stroke-[GrayText]'
        />
      </svg>
      {children}
    </BeamField>
  )
}

/** The beams' layout of a map: its size, and where each place sits on it, a unit to a degree. */
function mapLayout(places: readonly MapPlace[], bounds: MapBounds) {
  const at: Record<string, MapPoint> = {}
  for (const place of places) at[place.id] = projectPoint(place, bounds)
  return { ...mapSize(bounds), at }
}

/** The dots of `bounds`, with none within half the grid's step of a place, so its mark has no dot under it. */
function landOf(bounds: MapBounds, places: readonly MapPoint[]): MapPoint[] {
  return clearedDots(landDots(bounds), places, LAND_GRID.step / 2)
}

/** To three places, so the server's markup and the browser's agree. */
function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

/** The dots with none within `radius` of a place. */
function clearedDots(
  dots: readonly MapPoint[],
  places: readonly MapPoint[],
  radius: number,
): MapPoint[] {
  return dots.filter((dot) =>
    places.every((place) => Math.hypot(dot.x - place.x, dot.y - place.y) >= radius),
  )
}

export { DotMap, type MapPlace }
export { clearedDots, landOf, mapLayout }
