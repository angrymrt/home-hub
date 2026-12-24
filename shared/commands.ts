import type { HubState, LightGroup, Speaker } from './model.ts';

export type PlaybackAction = 'play' | 'pause' | 'previous' | 'next';

export type Command =
  | { type: 'lights.set'; lightGroupId: string; on?: boolean; brightness?: number }
  | { type: 'scene.activate'; lightGroupId: string; sceneId: string }
  | { type: 'speaker.set'; speakerId: string; power?: boolean; volume?: number; mute?: boolean; input?: string; station?: number }
  | { type: 'speaker.playback'; speakerId: string; action: PlaybackAction }
  /** Saves the station that is on as a favourite, or with `remove` forgets one. */
  | { type: 'speaker.favourite'; speakerId: string; remove?: number }
  /** Plays the station at this place in the menu the speaker is showing. */
  | { type: 'speaker.pick'; speakerId: string; index: number }
  | { type: 'speaker.group'; masterId: string; memberIds: string[] }
  /** Starts the kitchen timer, or with 0 seconds stops it and its alarm. */
  | { type: 'timer.set'; seconds: number }
  | { type: 'all.off' };

export type CommandResult = { ok: true; state: HubState } | { ok: false; error: string; state: HubState };

/** Commands with the same key replace each other while one is still waiting to be sent. */
export function commandKey(c: Command): string {
  switch (c.type) {
    case 'lights.set':
      return `${c.type}:${c.lightGroupId}:${c.on === undefined ? 'level' : 'power'}`;
    case 'scene.activate':
      return `${c.type}:${c.lightGroupId}`;
    case 'speaker.set':
      return `${c.type}:${c.speakerId}:${Object.keys(c).sort().join(',')}`;
    case 'speaker.playback':
      // A later play or pause replaces a waiting one; a skip must not.
      return `${c.type}:${c.speakerId}:${c.action === 'play' || c.action === 'pause' ? 'state' : c.action}`;
    case 'speaker.favourite':
      return `${c.type}:${c.speakerId}:${c.remove ?? 'save'}`;
    case 'speaker.pick':
      return `${c.type}:${c.speakerId}`;
    case 'speaker.group':
      return `${c.type}:${c.masterId}`;
    case 'timer.set':
    case 'all.off':
      return c.type;
  }
}

/** The expected state after a command: the UI shows this before the backend confirms. */
export function applyCommand(state: HubState, c: Command): HubState {
  const light = (id: string, patch: Partial<LightGroup>): HubState => {
    const current = state.lights[id];
    return current?.online ? { ...state, lights: { ...state.lights, [id]: { ...current, ...patch } } } : state;
  };
  const speakers = (change: (s: Speaker) => Speaker): HubState => ({
    ...state,
    speakers: Object.fromEntries(
      Object.entries(state.speakers).map(([id, s]) => [id, s.online ? change(s) : s]),
    ),
  });

  switch (c.type) {
    case 'timer.set':
      return { ...state, timer: c.seconds > 0 ? { endsAt: Date.now() + c.seconds * 1000 } : undefined };
    case 'lights.set': {
      const patch: Partial<LightGroup> = { activeSceneId: undefined };
      if (c.brightness !== undefined) Object.assign(patch, { brightness: c.brightness, on: true });
      if (c.on !== undefined) patch.on = c.on;
      return light(c.lightGroupId, patch);
    }
    case 'scene.activate':
      return light(c.lightGroupId, { on: true, activeSceneId: c.sceneId });
    case 'speaker.set':
      return speakers((s) => {
        if (s.id !== c.speakerId) return s;
        return {
          ...s,
          power: c.power ?? s.power,
          volume: c.volume ?? s.volume,
          muted: c.mute ?? (c.volume !== undefined ? false : s.muted),
          input: c.station !== undefined ? 'net_radio' : (c.input ?? s.input),
          station:
            c.station !== undefined
              ? s.stations.find((p) => p.num === c.station)?.name
              : c.input !== undefined
                ? undefined
                : s.station,
          nowPlaying: c.input !== undefined || c.station !== undefined ? undefined : s.nowPlaying,
          art: c.input !== undefined || c.station !== undefined ? undefined : s.art,
          transport: c.power === false || c.input !== undefined || c.station !== undefined ? undefined : s.transport,
          linkedTo: c.power === false || c.input !== undefined || c.station !== undefined ? undefined : s.linkedTo,
        };
      });
    case 'speaker.playback':
      // A skip changes the song, which only the speaker knows.
      if (c.action !== 'play' && c.action !== 'pause') return state;
      return speakers((s) => (s.id === c.speakerId && s.transport ? { ...s, transport: { ...s.transport, playing: c.action === 'play' } } : s));
    case 'speaker.favourite':
      // Which slot it lands in only the speaker knows.
      return speakers((s) => (s.id === c.speakerId && c.remove !== undefined ? { ...s, stations: s.stations.filter((p) => p.num !== c.remove) } : s));
    case 'speaker.pick':
      return speakers((s) => (s.id === c.speakerId ? { ...s, power: true, input: 'net_radio', station: undefined, nowPlaying: undefined, art: undefined, transport: undefined, linkedTo: undefined } : s));
    case 'speaker.group':
      return speakers((s) => {
        if (c.memberIds.includes(s.id)) return { ...s, power: true, linkedTo: c.masterId };
        if (s.linkedTo === c.masterId) return { ...s, linkedTo: undefined };
        if (s.id === c.masterId && c.memberIds.length) return { ...s, power: true, linkedTo: undefined };
        return s;
      });
    case 'all.off': {
      const off = speakers((s) => ({ ...s, power: false, linkedTo: undefined, transport: undefined }));
      return {
        ...off,
        lights: Object.fromEntries(
          Object.entries(state.lights).map(([id, g]) => [
            id,
            g.online ? { ...g, on: false, activeSceneId: undefined } : g,
          ]),
        ),
      };
    }
  }
}
