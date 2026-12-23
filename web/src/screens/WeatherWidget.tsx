import { t } from '../i18n.ts';
import type { Weather } from '../../../shared/model.ts';

/** WMO weather codes, grouped into what a glance from across the room needs. */
export function describe(code: number, isDay: boolean): [icon: string, text: string] {
  if (code === 0) return [isDay ? '☀️' : '🌙', t('Clear')];
  if (code <= 2) return [isDay ? '⛅' : '☁️', t('Partly cloudy')];
  if (code === 3) return ['☁️', t('Cloudy')];
  if (code <= 48) return ['🌫️', t('Fog')];
  if (code <= 57) return ['🌦️', t('Drizzle')];
  if (code <= 67) return ['🌧️', t('Rain')];
  if (code <= 77) return ['🌨️', t('Snow')];
  if (code <= 82) return ['🌦️', t('Showers')];
  if (code <= 86) return ['🌨️', t('Snow showers')];
  return ['⛈️', t('Thunderstorm')];
}

export function WeatherWidget({ weather, onOpen }: { weather: Weather; onOpen?: () => void }) {
  const [icon, text] = describe(weather.code, weather.isDay);
  // Only a button where it opens something; on the idle screen a tap just wakes the panel.
  const Tag = onOpen ? 'button' : 'div';
  return (
    <Tag className={weather.online ? 'weather' : 'weather stale'} onClick={onOpen}>
      <span className="weather-icon" aria-hidden="true">{icon}</span>
      <span className="weather-now">{Math.round(weather.temperature)}°</span>
      <span className="weather-details">
        <b>{text} · {Math.round(weather.high)}° / {Math.round(weather.low)}°</b>
        <span>
          {weather.place}
          {weather.mock && ` (${t('demo')})`}
          {!weather.online && ` · ${t('not updated')}`}
        </span>
      </span>
    </Tag>
  );
}
