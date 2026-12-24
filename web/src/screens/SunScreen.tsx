import type { Weather } from '../../../shared/model.ts';
import { CIVIL, GOLDEN, moon, moonPath, sunTimes } from '../astro.ts';
import { locale, t } from '../i18n.ts';
import { dayLabel, sunState } from '../logic.ts';
import { clock } from './format.ts';
import { describe } from './WeatherWidget.tsx';

const day = (date: Date) => date.toLocaleDateString('sv-SE');
const MoonDisc = ({ phase, label }: { phase: number; label: string }) => (
  <svg viewBox="-44 -44 88 88" role="img" aria-label={label}>
    <circle className="dark" r="40" />
    <path className="lit" d={moonPath(phase)} />
  </svg>
);
const phaseOf: Record<string, number> = { 'New moon': 0, 'First quarter': 0.25, 'Full moon': 0.5, 'Last quarter': 0.75 };

/** Part of a day as a percentage, from "HH:MM". */
const percent = (time: string) => ((Number(time.slice(0, 2)) * 60 + Number(time.slice(3))) / 1440) * 100;

const span = (ms: number) => `${Math.floor(ms / 3_600_000)} ${t('h')} ${Math.round((ms % 3_600_000) / 60_000)} min`;

/** The World Health Organization's steps; from 3 on, sunscreen is advised. */
function uvText(uv: number): string {
  const level = uv < 3 ? t('Low') : uv < 6 ? t('Moderate') : uv < 8 ? t('High') : t('Very high');
  return `${Math.round(uv)} \u00b7 ${level}${uv >= 3 ? ` \u00b7 ${t('use sunscreen')}` : ''}`;
}

export function SunScreen({ weather, now, onBack }: { weather: Weather; now: Date; onBack: () => void }) {
  const { latitude, longitude } = weather;
  const today = day(now);
  const sun = sunTimes(today, latitude, longitude);
  const yesterday = sunTimes(day(new Date(now.getTime() - 86_400_000)), latitude, longitude);
  const civil = sunTimes(today, latitude, longitude, CIVIL);
  const golden = sunTimes(today, latitude, longitude, GOLDEN);
  const state = sunState(weather.days, now);
  const forecast = weather.days.find((d) => d.date === today);
  const tonight = moon(now);
  const daysAway = (date: Date) => {
    const label = dayLabel(day(date), now, locale());
    if (label === 'Today') return t('Today');
    if (label === 'Tomorrow') return t('Tomorrow');
    const count = Math.round((Date.parse(day(date)) - Date.parse(today)) / 86_400_000);
    return t('in {count} days', { count });
  };
  /** Minutes of daylight on a date, from the same calculation for every day. */
  const minutesOn = (date: string) => {
    const times = sunTimes(date, latitude, longitude);
    return times ? (times.set.getTime() - times.rise.getTime()) / 60_000 : 0;
  };

  const longer = sun && yesterday ? Math.round((sun.set.getTime() - sun.rise.getTime() - (yesterday.set.getTime() - yesterday.rise.getTime())) / 60_000) : 0;
  const change =
    longer > 0 ? t('{count} min longer than yesterday', { count: longer }) : longer < 0 ? t('{count} min shorter than yesterday', { count: -longer }) : t('About as long as yesterday');

  // The arc is the daylight; at night the sun waits at the end it will come up from.
  const p = state?.isDay ? state.progress : state?.tomorrow ? 1 : 0;
  const x = (1 - p) ** 2 * 40 + 2 * (1 - p) * p * 400 + p ** 2 * 760;
  const y = (1 - p) ** 2 * 150 + 2 * (1 - p) * p * -100 + p ** 2 * 150;

  return (
    <main className="room sun-screen">
      <header>
        <button onClick={onBack}>{'\u2039'} {t('Back')}</button>
        <h1>{t('Sun and moon')}</h1>
        <span className="note">{weather.place}{weather.mock && ` (${t('demo')})`}</span>
      </header>

      <section className={state?.isDay ? 'card sun-arc day-sky' : 'card sun-arc night-sky'}>
        <svg viewBox="0 0 800 170" aria-hidden="true">
          <path className="path" d="M40 150 Q400 -100 760 150" />
          <path className="horizon" d="M10 150 H790" />
          <circle className={state?.isDay ? 'sun' : 'sun down'} cx={x} cy={y} r="16" />
        </svg>
        <div>
          <span>
            <small>{t('Sunrise')}</small>
            <b>{forecast?.sunrise ?? (sun ? clock(sun.rise) : '\u2013')}</b>
          </span>
          <span>
            <small>{t('Highest point')}</small>
            <b>{sun ? clock(sun.noon) : '\u2013'}</b>
          </span>
          <span>
            <small>{t('Sunset')}</small>
            <b>{forecast?.sunset ?? (sun ? clock(sun.set) : '\u2013')}</b>
          </span>
        </div>
      </section>

      <div className="sun-cards">
        <section className="card">
          <h2>{t('Today')}</h2>
          <dl>
            <dt>{t('Daylight')}</dt>
            <dd>
              {sun ? span(sun.set.getTime() - sun.rise.getTime()) : '\u2013'}
              <small>{change}</small>
            </dd>
            <dt>{t('Light from / until')}</dt>
            <dd>{civil ? `${clock(civil.rise)} \u2013 ${clock(civil.set)}` : '\u2013'}</dd>
            <dt>{t('Golden hour')}</dt>
            <dd>{golden && sun ? `${clock(sun.rise)} \u2013 ${clock(golden.rise)}, ${clock(golden.set)} \u2013 ${clock(sun.set)}` : t('All day, the sun stays low')}</dd>
            {forecast?.uv !== undefined && (
              <>
                <dt>{t('UV index')}</dt>
                <dd>{uvText(forecast.uv)}</dd>
              </>
            )}
          </dl>
        </section>

        <section className="card moon-card">
          <h2>{t('Moon')}</h2>
          <div className="moon-now">
            <MoonDisc phase={tonight.phase} label={t(tonight.name)} />
            <div>
              <b>{t(tonight.name)}</b>
              <span>{t('{percent}% lit', { percent: tonight.lit })}</span>
            </div>
          </div>
          <ul>
            {tonight.upcoming.map((phase) => (
              <li key={phase.name}>
                <MoonDisc phase={phaseOf[phase.name]!} label={t(phase.name)} />
                <span>
                  <b>{t(phase.name)}</b>
                  <small>{daysAway(phase.date)}</small>
                </span>
                <span>{phase.date.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' })}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card coming-card">
          <h2>{t('Coming days')}</h2>
          {weather.days.filter((d) => d.date > today && d.sunrise && d.sunset).map((d) => {
            const [icon, text] = describe(d.code, true);
            const minutes = minutesOn(d.date);
            const gain = Math.round(minutes - minutesOn(today));
            const label = dayLabel(d.date, now, locale())!;
            return (
              <div className="coming" key={d.date}>
                <span className="coming-icon" role="img" aria-label={text}>{icon}</span>
                <div>
                  <div className="coming-head">
                    <b>{label === 'Tomorrow' ? t('Tomorrow') : label}</b>
                    <span>{Math.round(d.high)}{'\u00b0'} <small>{Math.round(d.low)}{'\u00b0'}</small></span>
                  </div>
                  {/* The whole day from midnight to midnight, lit from sunrise to sunset. */}
                  <div className="daybar">
                    <i style={{ left: `${percent(d.sunrise!)}%`, width: `${percent(d.sunset!) - percent(d.sunrise!)}%` }} />
                  </div>
                  <div className="coming-times">
                    <span>{'\u2191'} {d.sunrise}</span>
                    <span>{span(minutes * 60_000)}{gain !== 0 && ` (${gain > 0 ? '+' : ''}${gain} min)`}</span>
                    <span>{'\u2193'} {d.sunset}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      </div>
    </main>
  );
}
