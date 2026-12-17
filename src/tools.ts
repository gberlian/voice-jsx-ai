import type { Tool } from './types'

const SKY: Record<number, string> = { 0: 'clear', 1: 'mostly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'fog', 51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'freezing rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains', 80: 'rain showers', 81: 'rain showers', 82: 'heavy rain showers', 85: 'snow showers', 86: 'heavy snow showers', 95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'thunderstorm with hail' }
const json = async (url: string, signal: AbortSignal) => {
  const r = await fetch(url, { signal })
  if (!r.ok) throw new Error('Open-Meteo answered ' + r.status)
  return r.json() as Promise<any>
}

/** Weather now and for three days in a named place, from Open-Meteo (no key). */
export const weather = (): Tool => ({
  name: 'weather',
  description: 'Weather now and for the next three days in a city or place.',
  params: { place: { type: 'string', description: 'City or place name, in any language', required: true } },
  async run(a, signal) {
    const place = String(a.place ?? '').trim()
    if (!place) return 'No place was named.'
    const found = (await json('https://geocoding-api.open-meteo.com/v1/search?count=1&name=' + encodeURIComponent(place), signal)).results?.[0]
    if (!found) return 'No place called “' + place + '” was found.'
    const w = await json('https://api.open-meteo.com/v1/forecast?latitude=' + found.latitude + '&longitude=' + found.longitude
      + '&current=temperature_2m,apparent_temperature,wind_speed_10m,weather_code&daily=temperature_2m_min,temperature_2m_max,precipitation_probability_max,weather_code&timezone=auto&forecast_days=3', signal)
    const c = w.current, d = w.daily
    const days = (d?.time ?? []).map((day: string, i: number) => day + ': ' + Math.round(d.temperature_2m_min[i]) + ' to ' + Math.round(d.temperature_2m_max[i]) + ' °C, '
      + (SKY[d.weather_code[i]] ?? 'code ' + d.weather_code[i]) + ', precipitation chance ' + (d.precipitation_probability_max[i] ?? 0) + '%')
    return [found.name + (found.country ? ', ' + found.country : '') + ' now: ' + Math.round(c.temperature_2m) + ' °C (feels like ' + Math.round(c.apparent_temperature) + '), '
      + (SKY[c.weather_code] ?? 'code ' + c.weather_code) + ', wind ' + Math.round(c.wind_speed_10m) + ' km/h.', ...days].join('\n')
  },
})
