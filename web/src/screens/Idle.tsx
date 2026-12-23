import type { Weather } from '../../../shared/model.ts';
import { clock, date } from './format.ts';
import { WeatherWidget } from './WeatherWidget.tsx';

/** Waking uses the click, not the touch-down, so the first tap never presses something underneath. */
export function Idle({ now, weather, onWake }: { now: Date; weather?: Weather; onWake: () => void }) {
  return (
    <button className="idle" onClick={onWake}>
      <span className="idle-time">{clock(now)}</span>
      <span>{date(now)}</span>
      {weather && <WeatherWidget weather={weather} />}
    </button>
  );
}
