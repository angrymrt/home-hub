import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { HubState, Room, Speaker } from '../../../shared/model.ts';
import type { Screen } from '../App.tsx';
import { t } from '../i18n.ts';
import { dashboardOf, gridFor } from '../logic.ts';
import type { Hub } from '../useHub.ts';
import { Dimmer } from './Dimmer.tsx';
import { CalendarTile } from './Agenda.tsx';
import { CogIcon, PowerIcon } from './icons.tsx';
import { SunTile } from './SunCycle.tsx';
import { VolumeBar } from './VolumeBar.tsx';
import { WasteWidget } from './Waste.tsx';
import { clock, date } from './format.ts';
import { WeatherWidget } from './WeatherWidget.tsx';

export function Home({ hub, state, now, open }: { hub: Hub; state: HubState; now: Date; open: (s: Screen) => void }) {
  const [confirming, setConfirming] = useState(false);
  const holdTimer = useRef<number>(undefined);
  const [hint, setHint] = useState(false);

  useEffect(() => {
    if (!hint) return;
    const timer = window.setTimeout(() => setHint(false), 2500);
    return () => window.clearTimeout(timer);
  }, [hint]);

  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => setConfirming(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirming]);

  const cancelHold = () => window.clearTimeout(holdTimer.current);
  const all = dashboardOf(state.rooms);
  const tiles = all.filter((tile) => !tile.room.small);
  const small = all.filter((tile) => tile.room.small);
  const grid = gridFor(tiles.length);

  return (
    <main className="home">
      <header>
        <div>
          <span className="time">{clock(now)}</span>
          <span className="date">{date(now)}</span>
        </div>
        {state.weather && <WeatherWidget weather={state.weather} onOpen={() => open({ name: 'weather' })} />}
        {/* Without a calendar tile the bar is the only place left, whatever was chosen. */}
        {state.waste && (state.settings.wasteIn !== 'calendar' || !state.calendar) && (
          <WasteWidget waste={state.waste} now={now} onOpen={() => open({ name: 'waste' })} />
        )}
        <button
          className="quiet cog"
          aria-label={t('Setup (hold)')}
          onPointerDown={() => (holdTimer.current = window.setTimeout(() => open({ name: 'setup' }), 1000))}
          onPointerUp={cancelHold}
          onPointerLeave={cancelHold}
          // A short tap says what to do, so the cog does not seem broken.
          onClick={() => setHint(true)}
        >
          <CogIcon />
          {hint && <span className="hint">{t('Hold to open setup')}</span>}
        </button>
        <button
          className={confirming ? 'all-off confirming' : 'all-off'}
          aria-label={t('All off')}
          onClick={() => {
            if (confirming) hub.send({ type: 'all.off' });
            setConfirming(!confirming);
          }}
        >
          <PowerIcon />
          {confirming && <span>{t('Tap again to turn off')}</span>}
        </button>
      </header>
      {!state.integrations.lights.online && (
        <p className="notice">{state.integrations.lights.detail ? t(state.integrations.lights.detail) : t('Connecting to the lights…')}. {t('Hold the cog for setup.')}</p>
      )}
      <section
        className="tiles"
        style={{ gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${grid.rows}, minmax(0, 1fr))` }}
      >
        {tiles.map(({ room, zones }) =>
          room.sun ? (
            <SunTile key={room.id} days={state.weather?.days ?? []} now={now} />
          ) : room.calendar ? (
            <CalendarTile key={room.id} state={state} now={now} open={() => open({ name: 'calendar' })} openWaste={() => open({ name: 'waste' })} />
          ) : (
          <Tile key={room.id} hub={hub} state={state} room={room} zones={zones} open={() => open({ name: 'room', roomId: room.id })} />
          ),
        )}
      </section>
      {small.length > 0 && (
        <section className="small-tiles">
          {small.map(({ room }) =>
            room.sun ? (
              <SunTile key={room.id} days={state.weather?.days ?? []} now={now} small />
            ) : room.calendar ? (
              <CalendarTile key={room.id} state={state} now={now} small open={() => open({ name: 'calendar' })} openWaste={() => open({ name: 'waste' })} />
            ) : (
              <SmallTile key={room.id} hub={hub} state={state} room={room} open={() => open({ name: 'room', roomId: room.id })} />
            ),
          )}
        </section>
      )}
    </main>
  );
}

function Tile({ hub, state, room, zones, open }: { hub: Hub; state: HubState; room: Room; zones: Room[]; open: () => void }) {
  const light = room.lightGroupId ? state.lights[room.lightGroupId] : undefined;
  const speakers = room.speakerIds.map((id) => state.speakers[id]).filter((s) => s !== undefined);
  const failed = [room.lightGroupId, ...room.speakerIds, ...zones.map((z) => z.lightGroupId)].some((id) => id && hub.failed.has(id));
  const lit = light?.online && light.on;
  const playing = speakers.some((s) => s.online && s.power);

  return (
    <article className={['tile', lit && 'lit', playing && 'playing', failed && 'failed'].filter(Boolean).join(' ')}>
      <button className="tile-title" onClick={open}>
        <h2>{room.name}{room.zone && <small>{t('Zone')}</small>}</h2>
        <span aria-hidden="true">›</span>
      </button>
      <div className="tile-body">
        {light && <Dimmer hub={hub} light={light} />}
        {(speakers.length > 0 || zones.length > 0) && (
          <div className="tile-side">
            {speakers.map((speaker) => (
              <MusicButton key={speaker.id} hub={hub} state={state} speaker={speaker} named={speakers.length > 1} />
            ))}
            {zones.length > 0 && (
              <div className="zones">
                {zones.map((zone) => {
                  const group = state.lights[zone.lightGroupId!];
                  if (!group) return null;
                  return (
                    <button
                      key={group.id}
                      className={group.online && group.on ? 'on' : ''}
                      disabled={!group.online}
                      aria-pressed={group.online && group.on}
                      onClick={() => hub.send({ type: 'lights.set', lightGroupId: group.id, on: !group.on })}
                    >
                      {group.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

/** One row: tap to switch, the arrow opens the room for dimming and everything else. */
function SmallTile({ hub, state, room, open }: { hub: Hub; state: HubState; room: Room; open: () => void }) {
  const light = room.lightGroupId ? state.lights[room.lightGroupId] : undefined;
  const speakers = room.speakerIds.map((id) => state.speakers[id]).filter((s) => s !== undefined);
  const failed = [room.lightGroupId, ...room.speakerIds].some((id) => id && hub.failed.has(id));
  const lit = light?.online && light.on;
  const playing = speakers.some((s) => s.online && s.power);

  return (
    <article className={['small-tile', lit && 'lit', playing && 'playing', failed && 'failed'].filter(Boolean).join(' ')}>
      {light ? (
        <button
          className={lit ? 'small-main on' : 'small-main'}
          disabled={!light.online}
          aria-pressed={lit}
          onClick={() => hub.send({ type: 'lights.set', lightGroupId: light.id, on: !light.on })}
        >
          <b>{room.name}</b>
          <span>{!light.online ? t('Offline') : light.on ? t('ON') : t('OFF')}</span>
        </button>
      ) : (
        <span className="small-main">
          <b>{room.name}</b>
        </span>
      )}
      {speakers.map((speaker) => (
        <button
          key={speaker.id}
          className={speaker.online && speaker.power ? 'small-music on' : 'small-music'}
          disabled={!speaker.online}
          aria-pressed={speaker.online && speaker.power}
          aria-label={t('Music {name}', { name: speaker.name })}
          onClick={() => hub.send({ type: 'speaker.set', speakerId: speaker.id, power: !speaker.power })}
        >
          🔊
        </button>
      ))}
      <button className="small-open" onClick={open} aria-label={t('Open {name}', { name: room.name })}>
        ›
      </button>
    </article>
  );
}

/** Music is blue and card-shaped, so it cannot be mistaken for a light. */
function MusicButton({ hub, state, speaker, named }: { hub: Hub; state: HubState; speaker: Speaker; named: boolean }) {
  const on = speaker.online && speaker.power;
  const master = speaker.linkedTo ? state.speakers[speaker.linkedTo] : undefined;
  const source = master ?? speaker;
  const input = t(source.inputs.find((i) => i.id === source.input)?.name ?? source.input);
  const title = !speaker.online
    ? t('Offline')
    : speaker.grouping
      ? t('Grouping…')
      : !speaker.power
        ? t('Off')
        : (source.nowPlaying?.title ?? source.station ?? input);
  const detail = !on ? t('Tap to play') : master ? t('With {name}', { name: master.name }) : source.nowPlaying?.artist || input;

  return (
    <div
      className={['music', on && 'on', on && source.art && 'has-art'].filter(Boolean).join(' ')}
      style={on && source.art ? ({ '--art': `url("${source.art}")` } as CSSProperties) : undefined}
    >
      <button
        className="music-power"
        disabled={!speaker.online}
        aria-pressed={on}
        onClick={() => hub.send({ type: 'speaker.set', speakerId: speaker.id, power: !speaker.power })}
      >
        <span className="brand">
          YAMAHA <strong>MusicCast</strong>
          {named && ` · ${speaker.name}`}
        </span>
        <b>{title}</b>
        <span>{detail}</span>
      </button>
      {on && <VolumeBar hub={hub} speaker={speaker} max={state.settings.maxVolume} />}
    </div>
  );
}
