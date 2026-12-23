/** The area every radar picture covers: KNMI's radar extent. */
export const radarArea = { west: 0, south: 48.9, east: 10.86, north: 55.97 };

export type TileLayer = 'satellite' | 'labels';

export interface RadarState {
  /** Only the frames that have been downloaded so far, oldest first. */
  frames: { time: string; url: string }[];
  /** Forecast rain at the chosen town, every 5 minutes. */
  rain: { time: string; mmPerHour: number }[];
  /** The last download failed; it is being retried. */
  failed?: boolean;
}
