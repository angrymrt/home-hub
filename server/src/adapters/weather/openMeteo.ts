// Open-Meteo (https://open-meteo.com/en/docs): free for non-commercial use, no key.
// Without a chosen place this shows demo weather and makes no requests.
import type { Place, Weather } from '../../../../shared/model.ts';

const REFRESH_MS = 15 * 60_000;
const RETRY_MS = 60_000;

const demo: Weather = { place: 'Demo town', temperature: 7, code: 2, isDay: true, high: 9, low: 3, online: true, mock: true };

export class WeatherService {
  #place: () => Place | undefined;
  #fetch: typeof fetch;
  #listeners: (() => void)[] = [];
  #current: Weather | undefined;
  #timer: NodeJS.Timeout | undefined;
  #request = 0;

  constructor(place: () => Place | undefined, fetchImpl: typeof fetch = fetch) {
    this.#place = place;
    this.#fetch = fetchImpl;
  }

  onChange(listener: () => void): void {
    this.#listeners.push(listener);
  }

  /** Demo weather until a place is chosen; nothing while the first reading is on its way. */
  snapshot(): Weather | undefined {
    return this.#place() ? this.#current : demo;
  }

  stop(): void {
    clearTimeout(this.#timer);
  }

  async refresh(): Promise<void> {
    this.stop();
    const place = this.#place();
    const request = ++this.#request;
    if (!place) return;
    let next: Weather | undefined;
    try {
      next = await this.#read(place);
    } catch {
      // Keep showing the last reading, marked as old.
      next = this.#current?.place === place.name ? { ...this.#current, online: false } : undefined;
    }
    if (request !== this.#request) return; // the place changed meanwhile
    this.#current = next;
    this.#timer = setTimeout(() => void this.refresh(), next?.online ? REFRESH_MS : RETRY_MS);
    this.#timer.unref();
    for (const listener of this.#listeners) listener();
  }

  async #read(place: Place): Promise<Weather> {
    const data = await this.#get('https://api.open-meteo.com/v1/forecast', {
      latitude: String(place.latitude),
      longitude: String(place.longitude),
      current: 'temperature_2m,weather_code,is_day',
      daily: 'temperature_2m_max,temperature_2m_min',
      timezone: 'auto',
      forecast_days: '1',
    });
    const number = (value: unknown): number => {
      if (typeof value !== 'number') throw new Error('Unexpected weather response');
      return value;
    };
    return {
      place: place.name,
      temperature: number(data.current?.temperature_2m),
      code: number(data.current?.weather_code),
      isDay: data.current?.is_day === 1,
      high: number(data.daily?.temperature_2m_max?.[0]),
      low: number(data.daily?.temperature_2m_min?.[0]),
      online: true,
      mock: false,
    };
  }

  async search(name: string): Promise<(Place & { region: string })[]> {
    const data = await this.#get('https://geocoding-api.open-meteo.com/v1/search', { name, count: '5', language: 'en' });
    return (data.results ?? []).map((r: { name: string; latitude: number; longitude: number; admin1?: string; country?: string }) => ({
      name: r.name,
      latitude: r.latitude,
      longitude: r.longitude,
      region: [r.admin1, r.country].filter(Boolean).join(', '),
    }));
  }

  async #get(base: string, query: Record<string, string>) {
    const response = await this.#fetch(`${base}?${new URLSearchParams(query)}`, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('The weather service did not answer');
    return (await response.json()) as any;
  }
}
