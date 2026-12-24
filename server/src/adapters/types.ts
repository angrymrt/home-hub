// One adapter per integration. A Home Assistant adapter would implement the same interfaces.
import type { PlaybackAction } from '../../../shared/commands.ts';
import type { FoundDevice, IntegrationStatus, LightGroup, RadioMenu, RadioStep, Speaker } from '../../../shared/model.ts';

export interface Adapter {
  start(): Promise<void>;
  stop(): Promise<void>;
  status(): IntegrationStatus;
  /** Calls back after anything in the adapter's state changed. */
  onChange(listener: () => void): void;
  discover(): Promise<FoundDevice[]>;
}

/** Commands resolve once the device accepted them and the adapter's own state reflects it. */
export interface LightsAdapter extends Adapter {
  groups(): LightGroup[];
  setGroup(id: string, patch: { on?: boolean; brightness?: number }): Promise<void>;
  activateScene(groupId: string, sceneId: string): Promise<void>;
  allOff(): Promise<void>;
  /** Looks up a bridge at a typed-in address, for when the search finds nothing. */
  probe(address: string): Promise<FoundDevice>;
  pair(deviceId: string): Promise<{ paired: boolean; message: string }>;
}

export interface Artwork {
  type: string;
  body: Uint8Array;
}

export interface AudioAdapter extends Adapter {
  /** The cover image behind a speaker's `art` path. */
  artwork(speakerId: string): Promise<Artwork | undefined>;
  speakers(): Speaker[];
  setSpeaker(id: string, patch: { power?: boolean; volume?: number; mute?: boolean; input?: string; station?: number }): Promise<void>;
  /** Only for a speaker that has `transport`. */
  setPlayback(speakerId: string, action: PlaybackAction): Promise<void>;
  /** Saves the station that is on, or removes the saved one with number `remove`. */
  setFavourite(speakerId: string, remove?: number): Promise<void>;
  /** Moves through the radio menu and returns the page now shown. */
  browseRadio(speakerId: string, step: RadioStep): Promise<RadioMenu>;
  /** Switches the speaker on if needed and plays an item of the menu. */
  playRadio(speakerId: string, index: number): Promise<void>;
  /** An empty member list dissolves the group. */
  setGroup(masterId: string, memberIds: string[]): Promise<void>;
  probe(address: string): Promise<FoundDevice>;
  /** Devices that discover() or probe() returned can be added, and removed by the same id. */
  add(deviceId: string): Promise<void>;
  remove(deviceId: string): Promise<void>;
}

/** The panel's own screen. */
export interface ScreenAdapter {
  /** Lowest brightness while true; the earlier brightness again when false. */
  setDimmed(dimmed: boolean): Promise<void>;
}
