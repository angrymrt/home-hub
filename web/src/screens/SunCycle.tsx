import type { ForecastDay } from '../../../shared/model.ts';
import { t } from '../i18n.ts';
import { sunState } from '../logic.ts';

const stars = [[14, 12], [38, 30], [61, 8], [96, 24], [121, 10], [152, 34], [184, 14], [27, 58], [172, 62]];

/**
 * A tile with a small sky: the sun, or at night the moon, travels from one horizon to the other.
 * The next sunrise or sunset is the big time; the one just passed is beside it.
 */
type TileProps = { days: ForecastDay[]; now: Date; small?: boolean; onOpen: () => void };

export function SunTile({ days, now, small, onOpen }: TileProps) {
  const sun = sunState(days, now);
  if (!sun) return null;
  const next = sun.isDay ? t('Sunset') : sun.tomorrow ? t('Up tomorrow') : t('Sunrise');
  const passed = sun.isDay ? t('Sunrise') : t('Sunset');
  const sky = sun.isDay ? 'day-sky' : 'night-sky';

  if (small) {
    return (
      <article className={`small-tile sun-small ${sky}`} role="button" tabIndex={0} onClick={onOpen}>
        <span aria-hidden="true">{sun.isDay ? '\u2600\ufe0f' : '\u{1F319}'}</span>
        <span>{next}</span>
        <b>{sun.to}</b>
      </article>
    );
  }

  // A point on the curve from (20, 88) over the top to (180, 88).
  const p = sun.progress;
  const x = (1 - p) ** 2 * 20 + 2 * (1 - p) * p * 100 + p ** 2 * 180;
  const y = (1 - p) ** 2 * 88 + 2 * (1 - p) * p * -42 + p ** 2 * 88;

  return (
    <article className={`tile sun-tile ${sky}`} role="button" tabIndex={0} onClick={onOpen}>
      <svg viewBox="0 0 200 100" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
        {!sun.isDay && stars.map(([cx, cy]) => <circle key={cx} className="star" cx={cx} cy={cy} r="1" />)}
        <path className="path" d="M20 88 Q100 -42 180 88" />
        <path className="horizon" d="M6 88 H194" />
        {sun.isDay ? (
          <g transform={`translate(${x} ${y})`}>
            <circle className="glow" r="17" />
            <circle className="sun" r="10" />
          </g>
        ) : (
          <path className="moon" transform={`translate(${x - 14} ${y - 14}) scale(1.2)`} d="M20 14.500A8.500 8.500 0 119.500 4a7 7 0 0010.500 10.500z" />
        )}
      </svg>
      <div className="sun-times">
        <span>
          <small>{passed}</small>
          <span>{sun.from}</span>
        </span>
        <span className="next">
          <small>{next}</small>
          <b>{sun.to}</b>
        </span>
      </div>
    </article>
  );
}

/** In the top bar: the next sunrise or sunset, and the one after it. */
export function SunNotice({ days, now, onOpen }: { days: ForecastDay[]; now: Date; onOpen: () => void }) {
  const sun = sunState(days, now);
  if (!sun) return null;
  const index = days.findIndex((d) => d.date === now.toLocaleDateString('sv-SE'));
  const tomorrow = days[index + 1] ?? days[index]!;
  // By day: tonight's sunset, then tomorrow's sunrise. By night: the sunrise, then that day's sunset.
  const then = sun.isDay ? tomorrow.sunrise : (sun.tomorrow ? tomorrow : days[index]!).sunset;
  const [first, second] = sun.isDay ? ['\u{1F319}', '\u2600\ufe0f'] : ['\u2600\ufe0f', '\u{1F319}'];
  return (
    <button className="sun-notice" onClick={onOpen} aria-label={t('Sun and moon')}>
      <b>
        <span aria-hidden="true">{first}</span> {sun.to}
      </b>
      <span>
        <span aria-hidden="true">{second}</span> {then}
      </span>
    </button>
  );
}
