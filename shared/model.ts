// Domain model shared by backend and UI. Nothing here is specific to Hue or Yamaha.
export interface Scene {
  id: string;
  name: string;
}

export interface LightGroup {
  id: string;
  /** A zone is a set of lamps that may cut across rooms. */
  kind: 'room' | 'zone';
  /** For a zone whose lamps are all in one room: that room's id. */
  parentId?: string;
  name: string;
  online: boolean;
  offlineLamps?: number;
  on: boolean;
  brightness: number; // 1-100
  scenes: Scene[];
  activeSceneId?: string;
}

export interface SpeakerInput {
  id: string;
  name: string;
}

export interface Station {
  num: number;
  name: string;
}

/** One page of a speaker's radio menu. */
export interface RadioMenu {
  title: string;
  /** 0 is the top. */
  depth: number;
  /** Position of the first item in the whole list, and the list's length. */
  offset: number;
  total: number;
  items: { index: number; name: string; folder: boolean; playable: boolean }[];
}

/** Where to go in the menu; without `open`, `back` or `top`, just show the page at `offset`. */
export interface RadioStep {
  offset?: number;
  open?: number;
  back?: boolean;
  top?: boolean;
}

export interface Speaker {
  id: string;
  name: string;
  online: boolean;
  power: boolean;
  volume: number; // 0-100, percentage of the device's own range
  muted: boolean;
  input: string;
  inputs: SpeakerInput[];
  /** Radio stations saved as presets on the device. */
  stations: Station[];
  /** Name of the radio station that is on. */
  station?: string;
  /** Cover of what is on, as a path on the panel's own backend. */
  art?: string;
  /** The song that is on, as far as the speaker knows it. */
  nowPlaying?: { title: string; artist: string };
  /** Set while what is on can be paused or skipped from the panel. */
  transport?: {
    playing: boolean;
    previous: boolean;
    next: boolean;
    /** Seconds into the song at the moment `at` (ms since 1970), and its length. Absent when unknown. */
    position?: number;
    duration?: number;
    at?: number;
  };
  /** Set when this speaker plays along with another one. */
  linkedTo?: string;
  /** A group is still being set up; some devices take minutes. */
  grouping?: boolean;
}

export interface IntegrationStatus {
  online: boolean;
  mock: boolean;
  detail?: string;
}

export interface Place {
  name: string;
  latitude: number;
  longitude: number;
}

export interface ForecastHour {
  time: string; // "HH:MM", local to the place
  temperature: number;
  code: number;
  isDay: boolean;
  rain?: number; // chance of rain, percent
  wind?: number; // km/h
  windFrom?: number; // degrees, the direction the wind comes from
}

export interface ForecastDay {
  date: string; // "YYYY-MM-DD"
  sunrise?: string; // "HH:MM", local to the place
  sunset?: string;
  uv?: number; // highest UV index that day
  code: number;
  high: number;
  low: number;
  rain?: number;
}

export interface Weather {
  hours: ForecastHour[];
  days: ForecastDay[];
  place: string;
  latitude: number;
  longitude: number;
  temperature: number; // degrees Celsius
  code: number; // WMO weather code
  isDay: boolean;
  high: number;
  low: number;
  online: boolean;
  mock: boolean;
}

/** Columns and rows on a grid of 4 columns and 6 rows to a screen. One row high shows just the essentials. */
export interface TileSize {
  w: number; // 1-4
  h: number; // 1-6
}

export interface Room {
  id: string;
  name: string;
  lightGroupId?: string;
  zone?: boolean;
  /** The calendar is placed, sized and hidden like a room. */
  calendar?: boolean;
  /** Sunrise and sunset, placed like a room too. */
  sun?: boolean;
  /** The kitchen timer, placed like a room too. */
  timer?: boolean;
  parentId?: string;
  speakerIds: string[];
  /** Left off the dashboard by choice. "All off" still includes it. */
  hidden: boolean;
  size: TileSize;
}

export interface Settings {
  maxVolume: number; // 0-100, enforced by the backend
  language: 'en' | 'nl';
  calendarEvents: number; // how many the dashboard tile lists
  wasteIn: 'bar' | 'calendar' | 'both'; // where collection days appear
  sunInBar: boolean; // sunrise and sunset in the top bar, besides any tile
  timerChoices: number[]; // the quick choices on the timer tile, in minutes
  clockSpeaker?: string; // the speaker whose song shows on the clock screen
}

export interface WasteAddress {
  id: string;
  community: string;
  label: string; // street and number, for the screen
}

export type WasteMatch = WasteAddress;

export interface Waste {
  address: string;
  /** Upcoming collection days, soonest first. */
  pickups: { date: string; types: string[] }[];
  online: boolean;
  mock: boolean;
}

export interface CalendarSource {
  id: string;
  name: string;
  colour: string;
  online: boolean;
}

export interface CalendarEvent {
  id: string;
  calendarId: string;
  title: string;
  location?: string;
  /** "YYYY-MM-DD" for all-day events (end is the day after), otherwise an ISO moment. */
  start: string;
  end: string;
  allDay: boolean;
}

/** The rest of an event, fetched only when someone opens it. */
export interface EventDetails {
  description?: string;
  organizer?: string;
  attendees: string[];
}

export interface Calendar {
  sources: CalendarSource[];
  events: CalendarEvent[];
  mock: boolean;
}

export interface HubState {
  rev: number;
  rooms: Room[];
  lights: Record<string, LightGroup>;
  speakers: Record<string, Speaker>;
  integrations: { lights: IntegrationStatus; audio: IntegrationStatus };
  settings: Settings;
  weather?: Weather;
  waste?: Waste;
  calendar?: Calendar;
  /** Set while the kitchen timer runs, and until someone stops its alarm. */
  timer?: Timer;
  /** A KNMI key is saved for the rain radar; the key itself never leaves the backend. */
  radarKey?: boolean;
}

export interface Timer {
  /** Moment the alarm goes off, ms since 1970. */
  endsAt: number;
}

export interface FoundDevice {
  id: string;
  name: string;
  address: string;
  added?: boolean;
}
