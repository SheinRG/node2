export function money(value: number | null | undefined, currency: string | null | undefined): string {
  if (value == null) return '?'
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currency || 'USD',
      maximumFractionDigits: 0,
    }).format(value)
  } catch {
    return `${Math.round(value).toLocaleString()} ${currency ?? ''}`.trim()
  }
}

export function shortTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

export function prettyDate(iso: string | null): string {
  if (!iso) return ''
  return new Date(iso + 'T00:00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })
}

export const CATEGORY_COLORS: Record<string, string> = {
  history: '#fbbf24',
  attractions: '#38bdf8',
  museums: '#a78bfa',
  food: '#f472b6',
  parks: '#34d399',
  shopping: '#fb923c',
  religious: '#facc15',
}

/** Colors for budget categories (sightseeing, food, stay, ...). */
export const BUDGET_COLORS = ['#ff8a4c', '#ff5e7e', '#a78bfa', '#38bdf8', '#34d399', '#fbbf24', '#f472b6']

/** Map stop numbers for a day's activities: 1, 2, 3... for those with coordinates, null for the rest. */
export function stopNumbers(activities: { lat: number | null; lon: number | null }[]): (number | null)[] {
  let n = 0
  return activities.map((a) => (a.lat != null && a.lon != null ? ++n : null))
}
