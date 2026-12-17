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

const text = (html: string) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, ' ').trim()

/** The current date and time, in a named time zone or the server's own. */
export const now = (): Tool => ({
  name: 'now',
  description: 'The current date, weekday and time, optionally in an IANA time zone such as Europe/Moscow.',
  params: { zone: { type: 'string', description: 'IANA time zone; empty for local time' } },
  run(a) {
    const zone = String(a.zone ?? '').trim() || undefined
    try { return new Date().toLocaleString('en-GB', { timeZone: zone, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }) + (zone ? ' (' + zone + ')' : '') }
    catch { return 'Unknown time zone ' + zone }
  },
})

/** Short Wikipedia extracts for a query, in a chosen language (no key). */
export const wikipedia = (lang = 'ru'): Tool => ({
  name: 'wikipedia',
  description: 'Encyclopedic facts about people, places, things and events, from Wikipedia.',
  params: { query: { type: 'string', description: 'What to look up', required: true } },
  async run(a, signal) {
    const r = await fetch('https://' + lang + '.wikipedia.org/w/api.php?action=query&generator=search&gsrlimit=2&prop=extracts&exintro=1&explaintext=1&exchars=700&format=json&gsrsearch=' + encodeURIComponent(String(a.query ?? '').slice(0, 120)), { headers: { 'User-Agent': 'voice-jsx-ai' }, signal })
    const pages = Object.values((await r.json() as any)?.query?.pages ?? {}) as any[]
    return pages.map(p => p.title + ': ' + p.extract).join('\n\n').slice(0, 1600) || 'Nothing found.'
  },
})

/** Web search results (title, address, snippet) from Brave Search (no key). */
export const webSearch = (): Tool => ({
  name: 'web_search',
  description: 'Search the web for fresh or exact facts: opening hours, prices, addresses, schedules, news. Returns titles, addresses and snippets.',
  params: { query: { type: 'string', description: 'Search query', required: true } },
  async run(a, signal) {
    const r = await fetch('https://search.brave.com/search?q=' + encodeURIComponent(String(a.query ?? '')), { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131 Safari/537.36' }, signal })
    const html = await r.text(), out: string[] = []
    for (const block of html.split('data-type="web"').slice(1)) {
      const title = block.match(/class="title[^"]*" title="([^"]*)"/)?.[1], cite = block.match(/<cite[^>]*>([\s\S]*?)<\/cite>/)?.[1], snip = block.match(/class="content [^"]*">([\s\S]*?)<\/div>/)?.[1]
      if (!title) continue
      out.push(text(title) + ' — ' + text(cite ?? '').replace(/ › /g, '/').replace(/\s+/g, '') + '\n' + text(snip ?? '')); if (out.length >= 5) break
    }
    return out.join('\n\n') || 'Nothing found.'
  },
})

/** The readable text of a web page, to answer from a page a search found. */
export const readPage = (): Tool => ({
  name: 'read_page',
  description: 'Read the text of a web page by its address, e.g. one found by web_search.',
  params: { url: { type: 'string', description: 'Full http(s) address', required: true } },
  async run(a, signal) {
    const url = String(a.url ?? '')
    if (!/^https?:\/\//.test(url)) return 'Not a web address.'
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal })
    return text(await r.text()).slice(0, 4000)
  },
})

/** The essential tools every voice agent gets: time, weather, Wikipedia, web search and page reading. */
export const essentials = (o: { lang?: string } = {}): Tool[] => [now(), weather(), wikipedia(o.lang ?? 'ru'), webSearch(), readPage()]
