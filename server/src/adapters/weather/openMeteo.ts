// Open-Meteo (https://open-meteo.com/en/docs): free for non-commercial use, no key.
// Without a chosen place this shows demo weather and makes no requests.
import type { Place, Weather } from '../../../../shared/model.ts';

const REFRESH_MS = 15 * 60_000;
const RETRY_MS = 60_000;

const demoDays = [2, 61, 3, 0, 80].map((code, i) => ({
  date: new Date(Date.now() + i * 86_400_000).toLocaleDateString('sv-SE'),
  code,
  high: 9 - (i % 4),
  low: 3 - (i % 3),
  rain: [10, 80, 30, 0, 60, 45, 5][i],
  sunrise: '08:46',
  sunset: '16:30',
  uv: 1,
}));

const demoHours = Array.from({ length: 6 }, (_, i) => ({
  time: `${String((9 + i) % 24).padStart(2, '0')}:00`,
  temperature: 7 + Math.round(2 * Math.sin(i / 3)),
  code: i < 3 ? 2 : 61,
  isDay: i < 9,
  rain: i * 7,
  wind: 12 + i * 2,
  windFrom: 225,
}));

const demo: Weather = {
  place: 'Demo town', latitude: 52.37, longitude: 4.9, temperature: 7, code: 2, isDay: true, high: 9, low: 3, online: true, mock: true,
  hours: demoHours,
  days: demoDays,
};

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
      hourly: 'temperature_2m,weather_code,precipitation_probability,is_day,wind_speed_10m,wind_direction_10m',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max',
      timezone: 'auto',
      forecast_days: '5',
      forecast_hours: '6', // counted from the current hour
    });
    const number = (value: unknown): number => {
      if (typeof value !== 'number') throw new Error('Unexpected weather response');
      return value;
    };
    const optional = (value: unknown) => (typeof value === 'number' ? value : undefined);
    const { hourly, daily } = data;
    const clockOf = (value: unknown) => (typeof value === 'string' ? value.slice(11, 16) : undefined);
    const hours = (hourly?.time ?? []).map((time: string, i: number) => ({
      time: time.slice(11, 16),
      temperature: number(hourly.temperature_2m?.[i]),
      code: number(hourly.weather_code?.[i]),
      isDay: hourly.is_day?.[i] === 1,
      rain: optional(hourly.precipitation_probability?.[i]),
      wind: optional(hourly.wind_speed_10m?.[i]),
      windFrom: optional(hourly.wind_direction_10m?.[i]),
    }));
    const days = (daily?.time ?? []).map((date: string, i: number) => ({
      date,
      code: number(daily.weather_code?.[i]),
      high: number(daily.temperature_2m_max?.[i]),
      low: number(daily.temperature_2m_min?.[i]),
      rain: optional(daily.precipitation_probability_max?.[i]),
      sunrise: clockOf(daily.sunrise?.[i]),
      sunset: clockOf(daily.sunset?.[i]),
      uv: optional(daily.uv_index_max?.[i]),
    }));
    if (!days.length) throw new Error('Unexpected weather response');
    return {
      hours,
      days,
      place: place.name,
      latitude: place.latitude,
      longitude: place.longitude,
      temperature: number(data.current?.temperature_2m),
      code: number(data.current?.weather_code),
      isDay: data.current?.is_day === 1,
      high: days[0].high,
      low: days[0].low,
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
