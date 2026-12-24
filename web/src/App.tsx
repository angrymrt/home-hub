import { useEffect, useState } from 'react';
import { AgendaScreen } from './screens/Agenda.tsx';
import { Forecast } from './screens/Forecast.tsx';
import { Home } from './screens/Home.tsx';
import { Idle } from './screens/Idle.tsx';
import { PullToRefresh } from './screens/PullToRefresh.tsx';
import { Alarm, IdleTimer, useAlarmSound } from './screens/Timer.tsx';
import { RoomScreen } from './screens/RoomScreen.tsx';
import { WasteScreen } from './screens/Waste.tsx';
import { SunScreen } from './screens/SunScreen.tsx';
import { Setup } from './screens/Setup.tsx';
import { setLanguage, t } from './i18n.ts';
import { isNight, onClock } from './logic.ts';
import { post, useHub } from './useHub.ts';

const IDLE_AFTER_MS = 120_000;

export type Screen = { name: 'home' } | { name: 'setup' } | { name: 'weather' } | { name: 'waste'; from?: 'calendar' } | { name: 'calendar' } | { name: 'sun' } | { name: 'room'; roomId: string };

export function App() {
  const hub = useHub();
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [now, setNow] = useState(() => new Date());
  const [lastTouch, setLastTouch] = useState(() => Date.now());

  useEffect(() => {
    const tick = window.setInterval(() => setNow(new Date()), 1000);
    const touch = (event: Event) => {
      // The clock screen's timer buttons are used without leaving that screen.
      if (event.target instanceof Element && event.target.closest('.idle-timer')) return;
      setLastTouch(Date.now());
    };
    window.addEventListener('pointerdown', touch);
    window.addEventListener('pointermove', touch);
    window.addEventListener('keydown', touch);
    return () => {
      window.clearInterval(tick);
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('pointermove', touch);
      window.removeEventListener('keydown', touch);
    };
  }, []);

  const idle = now.getTime() - lastTouch > IDLE_AFTER_MS;
  useEffect(() => {
    if (idle) setScreen({ name: 'home' });
  }, [idle]);

  // Also runs on load and on reconnecting, which undoes a dimming that was left behind.
  const timer = hub.state?.timer;
  const ringing = !!timer && now.getTime() >= timer.endsAt;
  useAlarmSound(ringing);
  const night = idle && isNight(now) && !ringing;
  useEffect(() => {
    if (hub.connected) post('/api/screen', { dimmed: night }).catch(() => {});
  }, [night, hub.connected]);

  const { state } = hub;
  // Set before anything renders, so every screen below reads the chosen language.
  setLanguage(state?.settings.language);
  if (!state) return <main className="loading">{t('Starting…')}</main>;
  document.documentElement.lang = state.settings.language;

  const room = screen.name === 'room' ? state.rooms.find((r) => r.id === screen.roomId) : undefined;
  return (
    <>
      <PullToRefresh />
      {!hub.connected && <div className="banner">{t('Lost the connection to the panel service. Reconnecting…')}</div>}
      {screen.name === 'setup' ? (
        <Setup hub={hub} state={state} onBack={() => setScreen({ name: 'home' })} />
      ) : screen.name === 'weather' && state.weather ? (
        <Forecast weather={state.weather} onBack={() => setScreen({ name: 'home' })} />
      ) : screen.name === 'waste' && state.waste ? (
        <WasteScreen waste={state.waste} now={now} onBack={() => setScreen(screen.from === 'calendar' ? { name: 'calendar' } : { name: 'home' })} />
      ) : screen.name === 'sun' && state.weather ? (
        <SunScreen weather={state.weather} now={now} onBack={() => setScreen({ name: 'home' })} />
      ) : screen.name === 'calendar' ? (
        <AgendaScreen
          state={state}
          now={now}
          onBack={() => setScreen({ name: 'home' })}
          openWaste={() => setScreen({ name: 'waste', from: 'calendar' })}
        />
      ) : room ? (
        <RoomScreen hub={hub} state={state} room={room} onBack={() => setScreen({ name: 'home' })} />
      ) : (
        <Home hub={hub} state={state} now={now} idle={idle} open={setScreen} sleep={() => setLastTouch(0)} />
      )}
      {hub.error && (
        <div className="toast" role="alert">
          {t('That did not work: {error}', { error: t(hub.error) })}
        </div>
      )}
      {idle && <Idle playing={onClock(state.speakers, state.settings.clockSpeaker)} night={night} now={now} weather={state.weather} waste={state.waste} onWake={() => setLastTouch(Date.now())} />}
      {idle && !night && timer && !ringing && <IdleTimer hub={hub} endsAt={timer.endsAt} now={now} />}
      {ringing && <Alarm onStop={() => hub.send({ type: 'timer.set', seconds: 0 })} />}
    </>
  );
}
