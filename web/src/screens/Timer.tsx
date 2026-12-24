import { useEffect, useState } from 'react';
import type { HubState } from '../../../shared/model.ts';
import { t } from '../i18n.ts';
import { countdown } from '../logic.ts';
import type { Hub } from '../useHub.ts';

const steps = [-10, -1, 1, 10];
const LONGEST = 180; // minutes that can be dialled in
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

/** The running timer in a corner of the clock screen. Touching it does not wake the panel. */
export function IdleTimer({ hub, endsAt, now }: { hub: Hub; endsAt: number; now: Date }) {
  const left = endsAt - Math.max(now.getTime(), Date.now());
  const seconds = Math.ceil(Math.max(0, left) / 1000);
  return (
    <div className="idle-timer">
      <div className="timer-main">
        <div className="timer-left" role="timer">⏲ {countdown(left)}</div>
        <button className="timer-go" aria-label={t('Stop timer')} onClick={() => hub.send({ type: 'timer.set', seconds: 0 })}>✕</button>
      </div>
      <div className="timer-row">
        {steps.map((by) => (
          <button key={by} disabled={seconds + by * 60 <= 0} onClick={() => hub.send({ type: 'timer.set', seconds: seconds + by * 60 })}>
            {by > 0 ? `+${by}` : `−${-by}`}
          </button>
        ))}
      </div>
    </div>
  );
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
  const choices = state.settings.timerChoices;
  const [minutes, setMinutes] = useState(choices[1]!); // what Start will run
  // The clock ticks once a second and may lag a tap, so never show more than what was set.
  const left = state.timer && state.timer.endsAt - Math.max(now.getTime(), Date.now());
  const set = (seconds: number) => hub.send({ type: 'timer.set', seconds });
  const seconds = Math.ceil(Math.max(0, left ?? 0) / 1000);
  const failed = hub.failed.has('timer') ? ' failed' : '';

  if (small) {
    return (
      <article className={`small-tile timer-small${failed}`}>
        <b>{left === undefined ? t('Timer') : countdown(left)}</b>
        {left === undefined ? (
          <button onClick={() => set(choices[1]! * 60)}>{t('{minutes} min', { minutes: choices[1]! })}</button>
        ) : (
          <button aria-label={t('Stop timer')} onClick={() => set(0)}>{t('Stop')}</button>
        )}
      </article>
    );
  }

  // Changes the time that is counting down, or else the time about to be started.
  const step = (by: number) => (left === undefined ? setMinutes(minutes + by) : set(seconds + by * 60));
  // Taking off more than there is would end the timer by surprise.
  const possible = (by: number) =>
    left === undefined ? minutes + by >= 1 && minutes + by <= LONGEST : seconds + by * 60 > 0;

  return (
    <article className={`tile${failed}`}>
      <div className="tile-head">
        <h2>{t('Timer')}</h2>
      </div>
      <div className="timer-body">
        {/* The time and its button share a line, so the steps still fit in a short tile. */}
        <div className="timer-main">
          <div className="timer-left" role="timer">{countdown(left ?? minutes * 60_000)}</div>
          {left === undefined ? (
            <button className="on timer-go" onClick={() => set(minutes * 60)}>{t('Start')}</button>
          ) : (
            <button className="timer-go" aria-label={t('Stop timer')} onClick={() => set(0)}>{t('Stop')}</button>
          )}
        </div>
        <div className="timer-row">
          {steps.map((by) => (
            <button key={by} disabled={!possible(by)} onClick={() => step(by)}>{by > 0 ? `+${by}` : `−${-by}`}</button>
          ))}
        </div>
        {left === undefined && (
          <div className="timer-row timer-quick">
            {choices.map((choice, i) => (
              <button key={i} onClick={() => set(choice * 60)}>{t('{minutes} min', { minutes: choice })}</button>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}
