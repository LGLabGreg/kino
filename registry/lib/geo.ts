/*
 * Places on a flat map of the world, by latitude and longitude, and the land
 * as a grid of dots. The map is equirectangular: a degree is one unit across
 * and one down, so a place's point is its longitude east of the map's west
 * edge and its latitude south of its north edge. The land is fixed data, a
 * point every 2.5 degrees with every other row set half a step east, made
 * once by `scripts/make-geo-land.ts` from Natural Earth: no map package, and
 * nothing worked out from shapes at runtime.
 *
 *   const bounds = WORLD
 *   projectPoint({ lat: 51.5, lng: -0.13 }, bounds) // { x: 179.87, y: 32.5 }
 *   dotsPath(landDots(bounds))                     // one path, a dot a point
 */

/** A place on the earth, in degrees: `lat` north of the equator, `lng` east of Greenwich. */
interface LatLng {
  lat: number
  lng: number
}

/** The part of the earth a map shows, in degrees. `west` is less than `east`: a map doesn't cross the date line. */
interface MapBounds {
  north: number
  south: number
  west: number
  east: number
}

/** A point on the map, in its own units: a degree each, from its west edge and its north edge. */
interface MapPoint {
  x: number
  y: number
}

/** The world, from 84°N, above Greenland, to 58°S, under Cape Horn: Antarctica is left out. */
const WORLD: MapBounds = { north: 84, south: -58, west: -180, east: 180 }

/** The land's grid: a point every `step` degrees, `rows` rows from `north` down, `columns` around the world. */
const LAND_GRID = { step: 2.5, north: 84, rows: 57, columns: 144 } as const

/**
 * Each row of the grid as runs of sea and land, sea first, in base 36, rows
 * joined by `|`: `3.a.2` is 3 points of sea, 10 of land, 2 of sea. Made by
 * `scripts/make-geo-land.ts`, from Natural Earth's land at 1:110m.
 */
const LAND =
  '13.8.7.a.28|x.3.2.5.1.k.f.3.8.1.h.3.x|r.1.5.1.4.3.2.l.e.1.1.2.1q|o.5.2.1.1.6.9.g.u.2.b.a.9.3.1.1.d|m.5.2.1.1.2.1.1.1.4.a.d.u.1.6.1.3.k.4.1.f|7.5.8.1.5.5.2.2.2.7.6.b.k.3.e.11.9|0.1.5.k.1.1.1.2.1.7.2.1.1.3.5.8.j.a.2.1.1.9.1.16|1.1.3.x.2.5.6.4.8.3.a.4.2.3.2.1l|6.t.9.1.7.3.k.4.1.1s|6.6.1.l.6.4.9.1.k.5.1.2.1.1e.3.4.4|9.2.7.h.6.6.u.2.3.1a.7.2.7|6.1.c.j.2.8.m.1.9.1a.8.2.8|k.j.2.9.i.1.1.3.1.1j.5.1.9|k.p.1.1.1.1.k.1.2.1l.f|m.o.2.3.k.1l.g|m.n.1.1.o.5.1.6.2.15.i|m.m.o.5.3.2.1.4.6.10.3.2.e|m.k.q.4.5.1.1.2.1.15.4.1.g|n.i.r.4.5.1.3.1.1.11.2.2.3.1.g|n.i.s.1.1.5.5.1.4.x.3.1.1.4.g|p.f.s.9.3.1.5.y.4.1.j|p.b.1.2.t.1g.o|q.1.1.5.6.1.r.i.1.6.1.r.o|s.5.x.j.1.6.4.1.1.l.p|u.3.5.2.p.l.2.8.4.8.1.9.q|t.4.2.2.4.1.n.l.2.7.6.5.3.5.u|v.6.t.l.2.5.7.4.5.5.5.1.n|y.4.r.n.1.3.9.3.7.4.4.1.o|11.2.q.p.c.2.7.5.4.2.m|11.1.3.4.l.q.a.1.a.1.7.1.m|13.1.1.7.j.p.c.1.g.2.l|15.9.i.3.3.h.l.1.5.1.p|15.b.o.f.k.1.5.2.p|13.c.o.e.m.2.2.5.o|14.e.m.c.o.2.2.3.1.1.4.1.1.1.g|13.i.j.b.q.1.5.1.6.4.e|14.i.j.b.r.2.a.4.d|14.h.k.a.w.1.a.1.4.1.8|15.g.k.b.10.3.h|15.f.k.c.2.2.u.4.2.2.e|17.d.l.a.3.2.t.9.e|17.d.l.8.4.2.t.b.d|18.b.n.8.3.2.r.e.c|17.a.o.8.4.1.r.f.c|18.9.p.7.x.f.b|17.9.q.6.y.f.b|17.8.s.5.y.4.3.8.b|17.5.1.1.t.1.12.1.7.6.c|17.6.27.4.c|16.5.2m.1.2|16.5.2b.1.a.1.2|16.3.2m.1.4|16.4.2q|15.3.2s|16.3.2r|17.2.2r|40'

/** The grid's point at `row` and `column`: every other row is set half a step east, so the dots pack as a weave. */
function landGridPoint(row: number, column: number): LatLng {
  const { step, north } = LAND_GRID
  return {
    lat: north - (row + 0.5) * step,
    lng: -180 + (column + 0.5 + (row % 2 === 1 ? 0.5 : 0)) * step,
  }
}

let landPoints: LatLng[] | undefined

/** Every point of the grid that is on land, read once from `LAND`. */
function allLand(): LatLng[] {
  if (landPoints) return landPoints
  const points: LatLng[] = []
  LAND.split('|').forEach((runs, row) => {
    let column = 0
    runs.split('.').forEach((run, index) => {
      const count = Number.parseInt(run, 36)
      // Runs go sea, land, sea, land: the odd ones are land.
      if (index % 2 === 1) {
        for (let at = column; at < column + count; at++)
          points.push(landGridPoint(row, at))
      }
      column += count
    })
  })
  landPoints = points
  return points
}

/** The map's size in its own units: a degree each way. */
function mapSize(bounds: MapBounds): { width: number; height: number } {
  return {
    width: bounds.east - bounds.west,
    height: bounds.north - bounds.south,
  }
}

/** Where `point` sits on the map of `bounds`, in the map's units. */
function projectPoint(point: LatLng, bounds: MapBounds): MapPoint {
  return {
    x: round(point.lng - bounds.west),
    y: round(bounds.north - point.lat),
  }
}

/** The land's dots inside `bounds`, as points on its map, row by row from the north and west to east. */
function landDots(bounds: MapBounds): MapPoint[] {
  return allLand()
    .filter(
      (point) =>
        point.lat <= bounds.north &&
        point.lat >= bounds.south &&
        point.lng >= bounds.west &&
        point.lng <= bounds.east,
    )
    .map((point) => projectPoint(point, bounds))
}

/**
 * Dots as one path of round-capped strokes that go nowhere, so thousands of
 * them are one element. Each dot along a row is a move from the one before
 * it, which keeps the path short; a new row starts from its own point.
 */
function dotsPath(dots: readonly MapPoint[]): string {
  let path = ''
  let last: MapPoint | undefined
  for (const dot of dots) {
    path +=
      last && last.y === dot.y ? `m${round(dot.x - last.x)} 0h0` : `M${dot.x} ${dot.y}h0`
    last = dot
  }
  return path
}

/** To three places, so the server's markup and the browser's agree. */
function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

export type { LatLng, MapBounds, MapPoint }
export { dotsPath, LAND_GRID, landDots, landGridPoint, mapSize, projectPoint, WORLD }
