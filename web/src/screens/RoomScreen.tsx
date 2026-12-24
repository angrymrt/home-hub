import { useEffect, useState, type CSSProperties } from 'react';
import type { HubState, LightGroup, Room, Speaker } from '../../../shared/model.ts';
import { t } from '../i18n.ts';
import type { Hub } from '../useHub.ts';
import { Dimmer } from './Dimmer.tsx';
import { PlayButton, SongProgress } from './Transport.tsx';
import { RadioBrowser } from './RadioBrowser.tsx';
import { Switch } from './Switch.tsx';
import { VolumeBar } from './VolumeBar.tsx';

export function RoomScreen({ hub, state, room, onBack }: { hub: Hub; state: HubState; room: Room; onBack: () => void }) {
  const light = room.lightGroupId ? state.lights[room.lightGroupId] : undefined;
  const speakers = room.speakerIds.map((id) => state.speakers[id]).filter((s) => s !== undefined);
  const zones = state.rooms.filter((z) => z.parentId === room.id && !z.hidden);
  const zoneLights = zones.map((z) => state.lights[z.lightGroupId!]).filter((g) => g !== undefined);
  const [browsing, setBrowsing] = useState<string>(); // speaker id
  const browsed = browsing ? state.speakers[browsing] : undefined;
  if (browsed?.online) return <RadioBrowser hub={hub} speaker={browsed} onClose={() => setBrowsing(undefined)} />;

  return (
    <main className="room">
      <header>
        <button onClick={onBack}>‹ {t('Back')}</button>
        <h1>{room.name}</h1>
      </header>
      <div className="columns">
        {/* Music sits beside the room's own lights, so a row of zones cannot push it off screen. */}
        {light && <LightCard hub={hub} light={light} title={t('Lights')} />}
        {speakers.map((speaker) => (
          <SpeakerCard key={speaker.id} hub={hub} state={state} speaker={speaker} browse={() => setBrowsing(speaker.id)} />
        ))}
        {zoneLights.map((group) => (
          <LightCard key={group.id} hub={hub} light={group} title={group.name} />
        ))}
      </div>
    </main>
  );
}

function LightCard({ hub, light, title }: { hub: Hub; light: LightGroup; title: string }) {
  return (
    <section className={hub.failed.has(light.id) ? 'card lights failed' : 'card lights'}>
      <div className="card-head">
        <div>
          <p className="brand">PHILIPS <strong>hue</strong></p>
          <h2>{title} {!light.online && <em>{t('Offline')}</em>}</h2>
        </div>
        <Switch
          on={light.online && light.on}
          disabled={!light.online}
          label={t('Lights {name}', { name: light.name })}
          onToggle={(on) => hub.send({ type: 'lights.set', lightGroupId: light.id, on })}
        />
      </div>
      <Dimmer hub={hub} light={light} />
      {light.online && light.offlineLamps ? <p className="notice">⚠ {t('{count} lamp(s) offline', { count: light.offlineLamps })}</p> : null}
      <div className="choices">
        {light.scenes.map((scene) => (
          <button
            key={scene.id}
            className={light.on && light.activeSceneId === scene.id ? 'on' : ''}
            disabled={!light.online}
            onClick={() => hub.send({ type: 'scene.activate', lightGroupId: light.id, sceneId: scene.id })}
          >
            {scene.name}
          </button>
        ))}
      </div>
    </section>
  );
}

function SpeakerCard({ hub, state, speaker, browse }: { hub: Hub; state: HubState; speaker: Speaker; browse: () => void }) {
  const all = Object.values(state.speakers);
  const others = all.filter((s) => s.id !== speaker.id);
  const members = others.filter((s) => s.linkedTo === speaker.id).map((s) => s.id);
  const master = speaker.linkedTo ? state.speakers[speaker.linkedTo] : undefined;
  const max = state.settings.maxVolume;
  const set = (patch: { power?: boolean; volume?: number; mute?: boolean; input?: string; station?: number }) =>
    hub.send({ type: 'speaker.set', speakerId: speaker.id, ...patch });

  // The station that is on here, and its place among the favourites.
  const onAir = speaker.online && speaker.power && !master && speaker.input === 'net_radio' && Boolean(speaker.station);
  const saved = onAir ? speaker.stations.find((s) => s.name === speaker.station) : undefined;
  const [removing, setRemoving] = useState(false);
  useEffect(() => {
    if (!removing) return;
    const timer = window.setTimeout(() => setRemoving(false), 4000);
    return () => window.clearTimeout(timer);
  }, [removing]);
  useEffect(() => setRemoving(false), [speaker.station]);

  return (
    <section className={hub.failed.has(speaker.id) ? 'card speaker failed' : 'card speaker'}>
      <div className="card-head">
        <div>
          <p className="brand">YAMAHA <strong>MusicCast</strong></p>
          <h2>{speaker.name} {!speaker.online && <em>{t('Offline')}</em>}</h2>
        </div>
        <Switch
          music
          on={speaker.online && speaker.power}
          disabled={!speaker.online}
          label={t('Music {name}', { name: speaker.name })}
          onToggle={(power) => set({ power })}
        />
      </div>
      {speaker.power && (speaker.nowPlaying || speaker.art || speaker.station) && (
        <div
          className={speaker.art ? 'now-playing has-art' : 'now-playing'}
          style={speaker.art ? ({ '--art': `url("${speaker.art}")` } as CSSProperties) : undefined}
        >
          <p>
            <b>{speaker.nowPlaying?.title ?? speaker.station}</b> {speaker.nowPlaying?.artist}
          </p>
          <PlayButton hub={hub} speaker={master ?? speaker} />
        </div>
      )}
      {speaker.power && <SongProgress hub={hub} speaker={master ?? speaker} />}
      {speaker.grouping && <p className="notice">{t('Grouping… this can take a few minutes.')}</p>}
      <VolumeBar hub={hub} speaker={speaker} max={max} />
      <div className="choices">
        {speaker.inputs.map((input) => (
          <button
            key={input.id}
            className={speaker.power && !master && speaker.input === input.id ? 'on' : ''}
            disabled={!speaker.online}
            onClick={() => set({ input: input.id, power: true })}
          >
            {t(input.name)}
          </button>
        ))}
      </div>
      {speaker.inputs.some((i) => i.id === 'net_radio') && (
        <div className="choices">
          <button disabled={!speaker.online} onClick={browse}>🔍 {t('Find station')}</button>
        </div>
      )}
      {speaker.stations.length > 0 || onAir ? (
        <div className="choices">
          <span>📻 {t('Radio')}</span>
          {speaker.stations.map((station) => (
            <button
              key={station.num}
              className={speaker.power && !master && speaker.input === 'net_radio' && speaker.station === station.name ? 'on' : ''}
              disabled={!speaker.online}
              onClick={() => set({ station: station.num, power: true })}
            >
              {station.name}
            </button>
          ))}
          {onAir && !saved && (
            <button onClick={() => hub.send({ type: 'speaker.favourite', speakerId: speaker.id })}>☆ {t('Save this station')}</button>
          )}
          {saved && (
            <button
              className={removing ? 'danger' : ''}
              onClick={() => {
                if (removing) hub.send({ type: 'speaker.favourite', speakerId: speaker.id, remove: saved.num });
                setRemoving(!removing);
              }}
            >
              {removing ? t('Tap again to remove') : `★ ${t('Remove from favourites')}`}
            </button>
          )}
        </div>
      ) : (
        speaker.online &&
        speaker.inputs.some((i) => i.id === 'net_radio') && (
          <p className="note">{t('Find a station, then tap the star to save it here.')}</p>
        )
      )}
      {master ? (
        <div className="choices">
          <span>{t('Playing along with {name}', { name: master.name })}</span>
          <button
            onClick={() =>
              hub.send({
                type: 'speaker.group',
                masterId: master.id,
                memberIds: all.filter((s) => s.linkedTo === master.id && s.id !== speaker.id).map((s) => s.id),
              })
            }
          >
            {t('Stop')}
          </button>
        </div>
      ) : (
        others.length > 0 && (
          <div className="choices">
            <span>{t('Also play in')}</span>
            {others.map((other) => {
              const linked = members.includes(other.id);
              return (
                <button
                  key={other.id}
                  className={linked ? 'on' : ''}
                  disabled={!speaker.online || !other.online}
                  onClick={() =>
                    hub.send({
                      type: 'speaker.group',
                      masterId: speaker.id,
                      memberIds: linked ? members.filter((id) => id !== other.id) : [...members, other.id],
                    })
                  }
                >
                  {other.name}
                </button>
              );
            })}
          </div>
        )
      )}
    </section>
  );
}
