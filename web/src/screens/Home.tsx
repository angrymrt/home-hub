import { useEffect, useRef, useState } from 'react';
import type { HubState, Room } from '../../../shared/model.ts';
import type { Screen } from '../App.tsx';
import { dashboardOf } from '../logic.ts';
import type { Hub } from '../useHub.ts';
import { Dimmer } from './Dimmer.tsx';
import { clock, date } from './format.ts';
import { WeatherWidget } from './WeatherWidget.tsx';

export function Home({ hub, state, now, open }: { hub: Hub; state: HubState; now: Date; open: (s: Screen) => void }) {
  const [confirming, setConfirming] = useState(false);
  const holdTimer = useRef<number>(undefined);

  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => setConfirming(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirming]);

  const cancelHold = () => window.clearTimeout(holdTimer.current);

  return (
    <main className="home">
      <header>
        <div>
          <span className="time">{clock(now)}</span>
          <span className="date">{date(now)}</span>
        </div>
        {state.weather && <WeatherWidget weather={state.weather} />}
        <button
          className="quiet"
          onPointerDown={() => (holdTimer.current = window.setTimeout(() => open({ name: 'setup' }), 1000))}
          onPointerUp={cancelHold}
          onPointerLeave={cancelHold}
        >
          Hold for setup
        </button>
        <button
          className={confirming ? 'all-off confirming' : 'all-off'}
          onClick={() => {
            if (confirming) hub.send({ type: 'all.off' });
            setConfirming(!confirming);
          }}
        >
          {confirming ? 'Tap again to turn off' : 'All off'}
        </button>
      </header>
      {!state.integrations.lights.online && (
        <p className="notice">{state.integrations.lights.detail ?? 'Connecting to the lights…'}. Hold for setup.</p>
      )}
      <section className="tiles">
        {dashboardOf(state.rooms).map(({ room, zones }) => (
          <Tile key={room.id} hub={hub} state={state} room={room} zones={zones} open={() => open({ name: 'room', roomId: room.id })} />
        ))}
      </section>
    </main>
  );
}

function Tile({ hub, state, room, zones, open }: { hub: Hub; state: HubState; room: Room; zones: Room[]; open: () => void }) {
  const light = room.lightGroupId ? state.lights[room.lightGroupId] : undefined;
  const speakers = room.speakerIds.map((id) => state.speakers[id]).filter((s) => s !== undefined);
  const failed = [room.lightGroupId, ...room.speakerIds, ...zones.map((z) => z.lightGroupId)].some((id) => id && hub.failed.has(id));
  const active = (light?.online && light.on) || speakers.some((s) => s.online && s.power);

  return (
    <article className={['tile', active && 'active', failed && 'failed'].filter(Boolean).join(' ')}>
      <button className="tile-title" onClick={open}>
        <h2>{room.name}{room.zone && <small>Zone</small>}</h2>
        <span aria-hidden="true">›</span>
      </button>
      <div className="tile-buttons">
        {light && <Dimmer hub={hub} light={light} />}
        {speakers.map((speaker) => (
          <button
            key={speaker.id}
            className={speaker.online && speaker.power ? 'toggle on' : 'toggle'}
            disabled={!speaker.online}
            aria-pressed={speaker.power}
            onClick={() => hub.send({ type: 'speaker.set', speakerId: speaker.id, power: !speaker.power })}
          >
            <b>🎵 {speakers.length > 1 ? speaker.name : 'Music'}</b>
            <span>
              {!speaker.online
                ? 'Offline'
                : speaker.grouping
                ? 'Grouping…'
                : !speaker.power
                  ? 'Off'
                  : speaker.linkedTo
                    ? `With ${state.speakers[speaker.linkedTo]?.name ?? 'another room'}`
                    : speaker.station ?? speaker.inputs.find((i) => i.id === speaker.input)?.name ?? speaker.input}
            </span>
          </button>
        ))}
      </div>
      {zones.length > 0 && (
        <div className="zones">
          {zones.map((zone) => {
            const group = state.lights[zone.lightGroupId!];
            if (!group) return null;
            const on = group.online && group.on;
            return (
              <button
                key={group.id}
                className={on ? 'on' : ''}
                disabled={!group.online}
                aria-pressed={on}
                onClick={() => hub.send({ type: 'lights.set', lightGroupId: group.id, on: !group.on })}
              >
                {group.name}
              </button>
            );
          })}
        </div>
      )}
    </article>
  );
}
