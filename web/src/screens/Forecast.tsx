import type { ForecastHour, Weather } from '../../../shared/model.ts';
import { locale, t } from '../i18n.ts';
import { Radar } from './Radar.tsx';
import { describe } from './WeatherWidget.tsx';

// The date has no time zone; noon UTC keeps it on the same day everywhere.
const dayName = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(locale(), { weekday: 'long', timeZone: 'UTC' });

const rainText = (chance: number | undefined) => (chance === undefined ? '' : `\u{1F4A7} ${Math.round(chance)}%`);

const compass = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

function Wind({ hour }: { hour: ForecastHour }) {
  if (hour.wind === undefined) return null;
  const from = hour.windFrom;
  return (
    <span className="wind">
      {from !== undefined && (
        <>
          {/* The arrow points where the wind is going; the letters say where it comes from. */}
          <i style={{ rotate: `${from + 180}deg` }} aria-hidden="true">{'\u2191'}</i> {t(compass[Math.round(from / 45) % 8]!)}
        </>
      )}
      <b>{Math.round(hour.wind)}</b> {t('km/h')}
    </span>
  );
}

export function Forecast({ weather, onBack }: { weather: Weather; onBack: () => void }) {
  return (
    <main className="room forecast">
      <header>
        <button onClick={onBack}>{'\u2039'} {t('Back')}</button>
        <h1>{weather.place}</h1>
        <span className="note">
          {weather.mock && `${t('Demo weather.')} `}
          {!weather.online && `${t('Not updated.')} `}
          Open-Meteo.com
        </span>
      </header>
      <div className="forecast-lower">
      <Radar weather={weather} />
      <div className="forecast-side">
      <section className="hours">
        {weather.hours.map((hour) => {
          const [icon, text] = describe(hour.code, hour.isDay);
          return (
            <div className="card" key={hour.time}>
              <span>{hour.time}</span>
              <span className="forecast-icon" role="img" aria-label={text}>{icon}</span>
              <b>{Math.round(hour.temperature)}{'\u00b0'}</b>
              <span className="rain">{rainText(hour.rain)}</span>
              <Wind hour={hour} />
            </div>
          );
        })}
      </section>
      <section className="days">
        {weather.days.map((day, index) => {
          const [icon, text] = describe(day.code, true);
          return (
            <div className="day" key={day.date}>
              <b>{index === 0 ? t('Today') : dayName(day.date)}</b>
              <span className="forecast-icon" aria-hidden="true">{icon}</span>
              <span>{text}</span>
              <span className="rain">{rainText(day.rain)}</span>
              <span className="range">
                <b>{Math.round(day.high)}{'\u00b0'}</b> {Math.round(day.low)}{'\u00b0'}
              </span>
            </div>
          );
        })}
      </section>
      </div>
      </div>
    </main>
  );
}
