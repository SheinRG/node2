// Dark Leaflet map (Stadia Maps 'Alidade Smooth Dark' tiles: free and keyless on localhost;
// CARTO's Dark Matter tiles now need an API key). Live mode: flies to the city when geocoding
// finishes and pops in place markers as find_places returns. Route mode: numbered stops for one
// day with a polyline that draws itself.
import L from 'leaflet'
import { useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'
import { MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap, ZoomControl } from 'react-leaflet'
import type { Place } from '../api'
import { CATEGORY_COLORS } from '../lib/format'

export type RouteStop = { name: string; lat: number; lon: number; n: number }

type Props = {
  center: { lat: number; lon: number } | null
  places?: Place[]
  route?: RouteStop[]
  routeKey?: string
}

// Leaflet icons are cached at module level. A new icon object makes Leaflet rebuild the marker,
// which would replay its pop-in animation every time the list of places grows.
const placeIcons = new Map<string, L.DivIcon>()
const stopIcons = new Map<number, L.DivIcon>()

function placeIcon(p: Place, delayMs: number): L.DivIcon {
  const key = `${p.name}|${p.category}`
  let icon = placeIcons.get(key)
  if (!icon) {
    const color = CATEGORY_COLORS[p.category ?? ''] ?? '#e2e8f0'
    icon = L.divIcon({
      className: 'pin-wrap',
      html: `<div class="pin" style="--c:${color};animation-delay:${delayMs}ms"></div>`,
      iconSize: [14, 14],
      iconAnchor: [7, 7],
    })
    placeIcons.set(key, icon)
  }
  return icon
}

function stopIcon(n: number): L.DivIcon {
  let icon = stopIcons.get(n)
  if (!icon) {
    icon = L.divIcon({
      className: 'pin-wrap',
      html: `<div class="route-pin" style="animation-delay:${n * 90}ms">${n}</div>`,
      iconSize: [26, 26],
      iconAnchor: [13, 13],
    })
    stopIcons.set(n, icon)
  }
  return icon
}

/** Places arrive in batches (one per find_places call); each batch pops in one marker after another. */
function popDelays(places: Place[]): number[] {
  const seen = new Map<string, number>()
  return places.map((p) => {
    const i = seen.get(p.category ?? '') ?? 0
    seen.set(p.category ?? '', i + 1)
    return i * 70
  })
}

function Camera({ center, route, routeKey }: Props) {
  const map = useMap()
  const reduce = useReducedMotion()
  const target = route ? routeKey : center ? `${center.lat},${center.lon}` : ''

  useEffect(() => {
    if (route && route.length > 1) {
      const bounds = L.latLngBounds(route.map((s) => [s.lat, s.lon] as [number, number]))
      if (reduce) map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 })
      else map.flyToBounds(bounds, { padding: [48, 48], maxZoom: 15, duration: 1.1 })
    } else if (route && route.length === 1) {
      map.flyTo([route[0].lat, route[0].lon], 14, { duration: reduce ? 0 : 1.1 })
    } else if (center) {
      if (reduce) map.setView([center.lat, center.lon], 12)
      else map.flyTo([center.lat, center.lon], 12, { duration: 2.2 })
    }
    // Fly only when the destination changes, not when a new array or object with the same
    // coordinates comes in on a re-render.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [map, reduce, target])
  return null
}

/** A polyline that draws itself: pathLength=1 lets a CSS dash animation cover any line length. */
function RouteLine({ stops }: { stops: RouteStop[] }) {
  const ref = useRef<L.Polyline>(null)
  useEffect(() => {
    const path = ref.current?.getElement()
    if (path) {
      path.setAttribute('pathLength', '1')
      path.classList.add('route-line')
    }
  }, [])
  return (
    <Polyline
      ref={ref}
      positions={stops.map((s) => [s.lat, s.lon] as [number, number])}
      pathOptions={{ color: '#ff8a4c', weight: 3, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }}
    />
  )
}

export default function LiveMap({ center, places = [], route, routeKey }: Props) {
  const delays = popDelays(places)

  return (
    // scrollWheelZoom off: the map sits inside a scrolling page, and the wheel should scroll the page.
    // Zoom still works with the +/- buttons, double click and pinch.
    <MapContainer center={[20, 10]} zoom={2} zoomControl={false} scrollWheelZoom={false} className="size-full" worldCopyJump>
      <TileLayer
        url="https://tiles.stadiamaps.com/tiles/alidade_smooth_dark/{z}/{x}/{y}{r}.png"
        attribution='&copy; <a href="https://stadiamaps.com/">Stadia Maps</a> &copy; <a href="https://openmaptiles.org/">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        maxZoom={20}
      />
      <ZoomControl position="topright" />
      <Camera center={center} route={route} routeKey={routeKey} />

      {!route &&
        places.map((p, i) => (
          <Marker key={p.name} position={[p.lat, p.lon]} icon={placeIcon(p, delays[i])}>
            <Tooltip direction="top" offset={[0, -8]}>
              {p.name} <span style={{ opacity: 0.6 }}>· {p.category}</span>
            </Tooltip>
          </Marker>
        ))}

      {route && (
        <>
          {route.length > 1 && <RouteLine key={routeKey} stops={route} />}
          {route.map((s) => (
            <Marker key={`${routeKey}-${s.n}`} position={[s.lat, s.lon]} icon={stopIcon(s.n)}>
              <Tooltip direction="top" offset={[0, -14]}>
                {s.n}. {s.name}
              </Tooltip>
            </Marker>
          ))}
        </>
      )}
    </MapContainer>
  )
}
