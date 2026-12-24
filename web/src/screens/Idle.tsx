import type { Waste, Weather } from '../../../shared/model.ts';
import { clock, date } from './format.ts';
import { WasteWidget, nextPickup } from './Waste.tsx';
import { dayLabel, type onClock } from '../logic.ts';
import { WeatherWidget } from './WeatherWidget.tsx';

/** Waking uses the click, not the touch-down, so the first tap never presses something underneath. */
export function Idle({ playing, left, night, now, weather, waste, onWake }: { playing?: ReturnType<typeof onClock>; left?: string; night: boolean; now: Date; weather?: Weather; waste?: Waste; onWake: () => void }) {
  // On the dimmed screen only the evening reminder is worth showing.
  const next = waste && nextPickup(waste, now);
  const remind = next && dayLabel(next.date, now) === 'Tomorrow';
  if (night) return <button className="idle night" onClick={onWake} />;
  return (
    <button className="idle" onClick={onWake}>
      <span className="idle-time">{clock(now)}</span>
      <span>{date(now)}</span>
      {left && <span className="idle-timer">⏲ {left}</span>}
      {weather && <WeatherWidget weather={weather} />}
      {playing && (
        <span className="idle-song">
          {playing.art && <img src={playing.art} alt="" />}
          <span>
            <b>{playing.title}</b>
            {playing.detail && <span>{playing.detail}</span>}
          </span>
        </span>
      )}
      {remind && <WasteWidget waste={waste!} now={now} />}
    </button>
  );
}
