import type { Weather } from '../../../shared/model.ts';

/** WMO weather codes, grouped into what a glance from across the room needs. */
function describe(code: number, isDay: boolean): [icon: string, text: string] {
  if (code === 0) return [isDay ? '☀️' : '🌙', 'Clear'];
  if (code <= 2) return [isDay ? '⛅' : '☁️', 'Partly cloudy'];
  if (code === 3) return ['☁️', 'Cloudy'];
  if (code <= 48) return ['🌫️', 'Fog'];
  if (code <= 57) return ['🌦️', 'Drizzle'];
  if (code <= 67) return ['🌧️', 'Rain'];
  if (code <= 77) return ['🌨️', 'Snow'];
  if (code <= 82) return ['🌦️', 'Showers'];
  if (code <= 86) return ['🌨️', 'Snow showers'];
  return ['⛈️', 'Thunderstorm'];
}

export function WeatherWidget({ weather }: { weather: Weather }) {
  const [icon, text] = describe(weather.code, weather.isDay);
  return (
    <div className={weather.online ? 'weather' : 'weather stale'}>
      <span className="weather-icon" aria-hidden="true">{icon}</span>
      <span className="weather-now">{Math.round(weather.temperature)}°</span>
      <span className="weather-details">
        <b>{text} · {Math.round(weather.high)}° / {Math.round(weather.low)}°</b>
        <span>
          {weather.place}
          {weather.mock && ' (demo)'}
          {!weather.online && ' · not updated'}
        </span>
      </span>
    </div>
  );
}
