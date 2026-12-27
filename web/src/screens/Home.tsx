import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { HubState, Room, Speaker } from '../../../shared/model.ts';
import type { Screen } from '../App.tsx';
import { t } from '../i18n.ts';
import { dashboardOf } from '../logic.ts';
import { post, type Hub } from '../useHub.ts';
import { Dimmer } from './Dimmer.tsx';
import { CalendarTile } from './Agenda.tsx';
import { CogIcon, MoonIcon, PencilIcon, PowerIcon } from './icons.tsx';
import { AddTiles, arranged, layoutOf, TileGrid, type Layout } from './EditTiles.tsx';
import { SunNotice, SunTile } from './SunCycle.tsx';
import { TimerTile } from './Timer.tsx';
import { PlayButton, SongProgress } from './Transport.tsx';
import { Switch } from './Switch.tsx';
import { VolumeBar } from './VolumeBar.tsx';
import { WasteWidget } from './Waste.tsx';
import { clock, date } from './format.ts';
import { WeatherWidget } from './WeatherWidget.tsx';

type HomeProps = { hub: Hub; state: HubState; now: Date; idle: boolean; open: (s: Screen) => void; sleep: () => void };

export function Home({ hub, state, now, idle, open, sleep }: HomeProps) {
  const [confirming, setConfirming] = useState(false);
  const holdTimer = useRef<number>(undefined);
  const [hint, setHint] = useState<'setup' | 'edit'>();
  const [draft, setDraft] = useState<Layout>(); // set while editing the tiles
  const [adding, setAdding] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const stopEditing = () => {
    setDraft(undefined);
    setAdding(false);
    setSaveFailed(false);
  };
  // Walking away leaves the dashboard as it was.
  useEffect(() => {
    if (idle) stopEditing();
  }, [idle]);

  useEffect(() => {
    if (!hint) return;
    const timer = window.setTimeout(() => setHint(undefined), 2500);
    return () => window.clearTimeout(timer);
  }, [hint]);

  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => setConfirming(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirming]);

  const cancelHold = () => window.clearTimeout(holdTimer.current);
  // Held for a second, so a child's tap does not open it.
  const hold = (action: () => void) => ({
    onPointerDown: () => (holdTimer.current = window.setTimeout(action, 1000)),
    onPointerUp: cancelHold,
    onPointerLeave: cancelHold,
  });
  const rooms = draft ? arranged(state.rooms, draft) : state.rooms;
  const tiles = dashboardOf(rooms);

  const save = () =>
    post('/api/setup/layout', draft)
      .then(stopEditing)
      .catch(() => setSaveFailed(true));

  const tileFor = (room: Room, zones: Room[]) => {
    const small = room.size.h === 1;
    const openRoom = () => open({ name: 'room', roomId: room.id });
    if (room.timer) return <TimerTile hub={hub} state={state} now={now} small={small} />;
    if (room.sun) return <SunTile days={state.weather?.days ?? []} now={now} small={small} onOpen={() => open({ name: 'sun' })} />;
    if (room.calendar) {
      return (
        <CalendarTile state={state} now={now} small={small} open={() => open({ name: 'calendar' })} openWaste={() => open({ name: 'waste' })} />
      );
    }
    return small ? <SmallTile hub={hub} state={state} room={room} open={openRoom} /> : <Tile hub={hub} state={state} room={room} zones={zones} open={openRoom} />;
  };

  return (
    <main className="home">
      <header>
        {draft ? (
          <>
            <div>
              <h1>{t('Edit tiles')}</h1>
              <span className="date">{saveFailed ? t('Saving did not work. Try again.') : t('Drag a tile to move it, or its corner to resize it.')}</span>
            </div>
            <button onClick={() => setAdding(true)}>+ {t('Add tile')}</button>
            <button onClick={stopEditing}>{t('Cancel')}</button>
            <button className="on" onClick={save}>{t('Done')}</button>
          </>
        ) : (
          <>
        {/* The time opens the calendar, when there is one to open. */}
        {state.calendar ? (
          <button className="clock" onClick={() => open({ name: 'calendar' })}>
            <span className="time">{clock(now)}</span>
            <span className="date">{date(now)}</span>
          </button>
        ) : (
          <div>
            <span className="time">{clock(now)}</span>
            <span className="date">{date(now)}</span>
          </div>
        )}
        {state.weather && <WeatherWidget weather={state.weather} onOpen={() => open({ name: 'weather' })} />}
        {state.weather && state.settings.sunInBar && (
          <SunNotice days={state.weather.days} now={now} onOpen={() => open({ name: 'sun' })} />
        )}
        {/* Without a calendar tile the bar is the only place left, whatever was chosen. */}
        {state.waste && (state.settings.wasteIn !== 'calendar' || !state.calendar) && (
          <WasteWidget waste={state.waste} now={now} onOpen={() => open({ name: 'waste' })} />
        )}
        <button className="quiet cog" aria-label={t('Edit tiles')} {...hold(() => setDraft(layoutOf(state.rooms)))} onClick={() => setHint('edit')}>
          <PencilIcon />
          {hint === 'edit' && <span className="hint">{t('Hold to edit the tiles')}</span>}
        </button>
        {/* A short tap says what to do, so the button does not seem broken. */}
        <button className="quiet cog" aria-label={t('Setup (hold)')} {...hold(() => open({ name: 'setup' }))} onClick={() => setHint('setup')}>
          <CogIcon />
          {hint === 'setup' && <span className="hint">{t('Hold to open setup')}</span>}
        </button>
        <button className="quiet cog" aria-label={t('Clock screen')} onClick={sleep}>
          <MoonIcon />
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
          </>
        )}
      </header>
      {!state.integrations.lights.online && (
        <p className="notice">{state.integrations.lights.detail ? t(state.integrations.lights.detail) : t('Connecting to the lights…')}. {t('Hold the cog for setup.')}</p>
      )}
      <TileGrid tiles={tiles} layout={draft} onChange={setDraft}>
        {({ room, zones }) => tileFor(room, zones)}
      </TileGrid>
      {adding && draft && <AddTiles rooms={rooms} layout={draft} onChange={setDraft} onClose={() => setAdding(false)} />}
    </main>
  );
}

function Tile({ hub, state, room, zones, open }: { hub: Hub; state: HubState; room: Room; zones: Room[]; open: () => void }) {
  const light = room.lightGroupId ? state.lights[room.lightGroupId] : undefined;
  const speakers = room.speakerIds.map((id) => state.speakers[id]).filter((s) => s !== undefined);
  const failed = [room.lightGroupId, ...room.speakerIds, ...zones.map((z) => z.lightGroupId)].some((id) => id && hub.failed.has(id));
  const lit = light?.online && light.on;
  const playing = speakers.some((s) => s.online && s.power);
  const scenes = light?.scenes ?? [];

  // A speaker's own tile is one surface, not a card inside a card.
  const speakerOnly = !light && zones.length === 0 && speakers.length === 1;

  return (
    <article className={['tile', speakerOnly && 'speaker-tile', lit && 'lit', playing && 'playing', failed && 'failed'].filter(Boolean).join(' ')}>
      <div className="tile-head">
        <button className="tile-title" onClick={open}>
          <h2>{room.name}{room.zone && <small>{t('Zone')}</small>}</h2>
          <span aria-hidden="true">›</span>
        </button>
        {light && (
          <Switch
            on={Boolean(lit)}
            disabled={!light.online}
            label={t('Lights {name}', { name: light.name })}
            onToggle={(on) => hub.send({ type: 'lights.set', lightGroupId: light.id, on })}
          />
        )}
        {speakerOnly && (
          <Switch
            music
            on={playing}
            disabled={!speakers[0]!.online}
            label={t('Music {name}', { name: speakers[0]!.name })}
            onToggle={(power) => hub.send({ type: 'speaker.set', speakerId: speakers[0]!.id, power })}
          />
        )}
      </div>
      <div className="tile-body">
        {light && <Dimmer hub={hub} light={light} />}
        {(speakers.length > 0 || zones.length > 0 || scenes.length > 0) && (
          <div className="tile-side">
            {speakers.map((speaker) => (
              <MusicButton key={speaker.id} hub={hub} state={state} speaker={speaker} named={speakers.length > 1} switched={!speakerOnly} />
            ))}
            {light && scenes.length > 0 && (
              <div className="zones scenes">
                {scenes.map((scene) => (
                  <button
                    key={scene.id}
                    className={lit && light.activeSceneId === scene.id ? 'on' : ''}
                    disabled={!light.online}
                    aria-pressed={Boolean(lit && light.activeSceneId === scene.id)}
                    onClick={() => hub.send({ type: 'scene.activate', lightGroupId: light.id, sceneId: scene.id })}
                  >
                    {scene.name}
                  </button>
                ))}
              </div>
            )}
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

/** One row: the name opens the room for dimming and everything else, the switch is on the right. */
function SmallTile({ hub, state, room, open }: { hub: Hub; state: HubState; room: Room; open: () => void }) {
  const light = room.lightGroupId ? state.lights[room.lightGroupId] : undefined;
  const speakers = room.speakerIds.map((id) => state.speakers[id]).filter((s) => s !== undefined);
  const failed = [room.lightGroupId, ...room.speakerIds].some((id) => id && hub.failed.has(id));
  const lit = light?.online && light.on;
  const playing = speakers.some((s) => s.online && s.power);

  return (
    <article className={['small-tile', lit && 'lit', playing && 'playing', failed && 'failed'].filter(Boolean).join(' ')}>
      <button className="small-main" onClick={open} aria-label={t('Open {name}', { name: room.name })}>
        <b>{room.name}</b>
        <span aria-hidden="true">›</span>
      </button>
      {speakers.map((speaker) => (
        <Switch
          key={speaker.id}
          music
          text="🔊"
          on={speaker.online && speaker.power}
          disabled={!speaker.online}
          label={t('Music {name}', { name: speaker.name })}
          onToggle={(power) => hub.send({ type: 'speaker.set', speakerId: speaker.id, power })}
        />
      ))}
      {light && (
        <Switch
          on={Boolean(lit)}
          disabled={!light.online}
          label={t('Lights {name}', { name: light.name })}
          onToggle={(on) => hub.send({ type: 'lights.set', lightGroupId: light.id, on })}
        />
      )}
    </article>
  );
}

/** Music is blue and card-shaped, so it cannot be mistaken for a light. */
function MusicButton({ hub, state, speaker, named, switched }: { hub: Hub; state: HubState; speaker: Speaker; named: boolean; switched: boolean }) {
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
      <div className="music-main">
        {switched && (
          <div className="music-switch-row">
            <Switch
              music
              on={on}
              disabled={!speaker.online}
              label={t('Music {name}', { name: speaker.name })}
              onToggle={(power) => hub.send({ type: 'speaker.set', speakerId: speaker.id, power })}
            />
          </div>
        )}
        <div className="music-song">
      <button
        className="music-power"
        disabled={!speaker.online}
        // Tapping the card may start the music, but only the switch stops it.
        onClick={() => !speaker.power && hub.send({ type: 'speaker.set', speakerId: speaker.id, power: true })}
      >
        <span className="brand">
          YAMAHA <strong>MusicCast</strong>
          {named && ` · ${speaker.name}`}
        </span>
        <b>{title}</b>
        <span>{detail}</span>
      </button>
          {/* Playing along: the buttons steer the speaker that leads. */}
          {on && <PlayButton hub={hub} speaker={source} />}
        </div>
        {on && <SongProgress hub={hub} speaker={source} />}
      </div>
      {on && <VolumeBar hub={hub} speaker={speaker} max={state.settings.maxVolume} />}
    </div>
  );
}
