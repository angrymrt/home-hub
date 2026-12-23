import type { HubState, LightGroup, Room, Speaker } from '../../../shared/model.ts';
import type { Hub } from '../useHub.ts';
import { Dimmer } from './Dimmer.tsx';

export function RoomScreen({ hub, state, room, onBack }: { hub: Hub; state: HubState; room: Room; onBack: () => void }) {
  const light = room.lightGroupId ? state.lights[room.lightGroupId] : undefined;
  const speakers = room.speakerIds.map((id) => state.speakers[id]).filter((s) => s !== undefined);
  const zones = state.rooms.filter((z) => z.parentId === room.id && !z.hidden);
  const lights = [light, ...zones.map((z) => state.lights[z.lightGroupId!])].filter((g) => g !== undefined);

  return (
    <main className="room">
      <header>
        <button onClick={onBack}>‹ Back</button>
        <h1>{room.name}</h1>
      </header>
      <div className="columns">
        {lights.map((group) => (
          <LightCard key={group.id} hub={hub} light={group} title={group.id === light?.id ? 'Lights' : group.name} />
        ))}
        {speakers.map((speaker) => (
          <SpeakerCard key={speaker.id} hub={hub} state={state} speaker={speaker} />
        ))}
      </div>
    </main>
  );
}

function LightCard({ hub, light, title }: { hub: Hub; light: LightGroup; title: string }) {
  return (
    <section className={hub.failed.has(light.id) ? 'card failed' : 'card'}>
      <h2>💡 {title} {!light.online && <em>Offline</em>}</h2>
      <Dimmer hub={hub} light={light} />
      {light.online && light.offlineLamps ? <p className="notice">⚠ {light.offlineLamps} lamp(s) offline</p> : null}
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

function SpeakerCard({ hub, state, speaker }: { hub: Hub; state: HubState; speaker: Speaker }) {
  const all = Object.values(state.speakers);
  const others = all.filter((s) => s.id !== speaker.id);
  const members = others.filter((s) => s.linkedTo === speaker.id).map((s) => s.id);
  const master = speaker.linkedTo ? state.speakers[speaker.linkedTo] : undefined;
  const max = state.settings.maxVolume;
  const set = (patch: { power?: boolean; volume?: number; input?: string }) =>
    hub.send({ type: 'speaker.set', speakerId: speaker.id, ...patch });
  const volume = (value: number) => set({ volume: Math.min(max, Math.max(0, value)) });

  return (
    <section className={hub.failed.has(speaker.id) ? 'card failed' : 'card'}>
      <h2>🎵 {speaker.name} {!speaker.online && <em>Offline</em>}</h2>
      <button
        className={speaker.power ? 'toggle on' : 'toggle'}
        disabled={!speaker.online}
        onClick={() => set({ power: !speaker.power })}
      >
        {speaker.power ? 'On' : 'Off'}
      </button>
      <label>
        Volume {speaker.volume}
        <span className="volume">
          <button disabled={!speaker.online} onClick={() => volume(speaker.volume - 3)} aria-label="Quieter">−</button>
          <input
            type="range"
            min={0}
            max={max}
            value={Math.min(speaker.volume, max)}
            disabled={!speaker.online}
            onChange={(e) => volume(Number(e.target.value))}
          />
          <button disabled={!speaker.online} onClick={() => volume(speaker.volume + 3)} aria-label="Louder">+</button>
        </span>
      </label>
      <div className="choices">
        {speaker.inputs.map((input) => (
          <button
            key={input.id}
            className={speaker.power && !master && speaker.input === input.id ? 'on' : ''}
            disabled={!speaker.online}
            onClick={() => set({ input: input.id, power: true })}
          >
            {input.name}
          </button>
        ))}
      </div>
      {master ? (
        <div className="choices">
          <span>Playing along with {master.name}</span>
          <button
            onClick={() =>
              hub.send({
                type: 'speaker.group',
                masterId: master.id,
                memberIds: all.filter((s) => s.linkedTo === master.id && s.id !== speaker.id).map((s) => s.id),
              })
            }
          >
            Stop
          </button>
        </div>
      ) : (
        others.length > 0 && (
          <div className="choices">
            <span>Also play in</span>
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
