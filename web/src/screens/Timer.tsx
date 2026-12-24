import { useEffect } from 'react';
import type { HubState } from '../../../shared/model.ts';
import { t } from '../i18n.ts';
import { countdown } from '../logic.ts';
import type { Hub } from '../useHub.ts';

const choices = [1, 5, 10, 15];
const RING_FOR_MS = 120_000;

let audio: AudioContext | undefined;
// A browser only plays sound after a touch, so the first one gets the audio ready.
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => {
    audio ??= new AudioContext();
    void audio.resume();
  });
}

/** Three beeps a second, for two minutes at most. */
export function useAlarmSound(ringing: boolean) {
  useEffect(() => {
    if (!ringing) return;
    const beep = () => {
      audio ??= new AudioContext();
      void audio.resume();
      for (let i = 0; i < 3; i += 1) {
        const at = audio.currentTime + i * 0.2;
        const tone = audio.createOscillator();
        const level = audio.createGain();
        tone.frequency.value = 880;
        level.gain.setValueAtTime(0.4, at);
        level.gain.exponentialRampToValueAtTime(0.001, at + 0.15);
        tone.connect(level).connect(audio.destination);
        tone.start(at);
        tone.stop(at + 0.15);
      }
    };
    beep();
    const repeat = window.setInterval(beep, 1000);
    const quiet = window.setTimeout(() => window.clearInterval(repeat), RING_FOR_MS);
    return () => {
      window.clearInterval(repeat);
      window.clearTimeout(quiet);
    };
  }, [ringing]);
}

/** Over everything, and one tap anywhere ends it. */
export function Alarm({ onStop }: { onStop: () => void }) {
  return (
    <button className="alarm" onClick={onStop}>
      <b>{t('Time is up')}</b>
      <span>{t('Stop')}</span>
    </button>
  );
}

export function TimerTile({ hub, state, now, small }: { hub: Hub; state: HubState; now: Date; small?: boolean }) {
  // The clock ticks once a second and may lag a tap, so never show more than what was set.
  const left = state.timer && state.timer.endsAt - Math.max(now.getTime(), Date.now());
  const set = (seconds: number) => hub.send({ type: 'timer.set', seconds });
  const more = () => set(Math.ceil(Math.max(0, left ?? 0) / 1000) + 60);
  const failed = hub.failed.has('timer') ? ' failed' : '';

  if (small) {
    return (
      <article className={`small-tile timer-small${failed}`}>
        <b>{left === undefined ? t('Timer') : countdown(left)}</b>
        {left === undefined ? (
          <button onClick={() => set(5 * 60)}>{t('{minutes} min', { minutes: 5 })}</button>
        ) : (
          <button aria-label={t('Stop timer')} onClick={() => set(0)}>{t('Stop')}</button>
        )}
      </article>
    );
  }

  return (
    <article className={`tile${failed}`}>
      <div className="tile-head">
        <h2>{t('Timer')}</h2>
      </div>
      {left === undefined ? (
        <div className="timer-choices">
          {choices.map((minutes) => (
            <button key={minutes} onClick={() => set(minutes * 60)}>{t('{minutes} min', { minutes })}</button>
          ))}
        </div>
      ) : (
        <>
          <div className="timer-left" role="timer">{countdown(left)}</div>
          <div className="timer-choices">
            <button onClick={more}>{t('+1 min')}</button>
            <button aria-label={t('Stop timer')} onClick={() => set(0)}>{t('Stop')}</button>
          </div>
        </>
      )}
    </article>
  );
}
