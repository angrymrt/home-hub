import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { Weather } from '../../../shared/model.ts';
import { radarArea, type RadarState, type TileLayer } from '../../../shared/radar.ts';
import { t } from '../i18n.ts';
import { beaufort, project, tilesFor } from '../logic.ts';
import { clock } from './format.ts';

const MIN_ZOOM = 7;
const MAX_ZOOM = 12;
const corner = { nw: project(radarArea.west, radarArea.north), se: project(radarArea.east, radarArea.south) };

/** KNMI's rain forecast over satellite imagery, with a time graph to drag along. */
export function Radar({ weather }: { weather: Weather }) {
  const [state, setState] = useState<RadarState>({ frames: [], rain: [] });
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  const available = !weather.mock;

  useEffect(() => {
    if (!available) return;
    // The backend fills in frames one by one, so keep asking while the screen is open.
    const load = () =>
      fetch('/api/radar')
        .then((r) => r.json())
        .then(setState)
        .catch(() => {});
    void load();
    const timer = window.setInterval(load, 3000);
    return () => window.clearInterval(timer);
  }, [available]);

  const { frames, rain } = state;
  // The graph's times, or the pictures' own when the graph could not be read.
  const times = rain.length ? rain : frames;
  const count = times.length;
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setStep((s) => s + 1), 500);
    return () => window.clearInterval(timer);
  }, [playing]);

  if (!available) {
    return (
      <figure className="radar">
        <p>{t('Set your town in setup to see the rain radar.')}</p>
      </figure>
    );
  }

  const index = count ? step % count : 0;
  const time = Date.parse(times[index]?.time ?? '');
  // The picture nearest to the chosen time among those that have arrived.
  const distance = (f: { time: string }) => Math.abs(Date.parse(f.time) - time);
  const frame = frames.reduce<RadarState['frames'][number] | undefined>(
    (best, f) => (!best || distance(f) < distance(best) ? f : best),
    undefined,
  );
  const hourLabel = Number.isNaN(time) ? '' : `${String(new Date(time + 30 * 60_000).getHours()).padStart(2, '0')}:00`;
  const hour = weather.hours.find((h) => h.time === hourLabel) ?? weather.hours[0];
  const mm = rain[index]?.mmPerHour;
  const timeline = times.map((t, i) => ({ time: t.time, mmPerHour: rain[i]?.mmPerHour ?? 0 }));

  return (
    <figure className="radar">
      <div className="radar-stats">
        <div>
          <span aria-hidden="true">{'\u{1F552}'}</span>
          <b>{Number.isNaN(time) ? '\u2013' : clock(new Date(time))}</b>
        </div>
        <div>
          <span aria-hidden="true">{'\u{1F4A7}'}</span>
          <b>{mm === undefined ? '\u2013' : mm < 0.05 ? '0' : mm.toFixed(1)} mm/h</b>
        </div>
        <div>
          <span aria-hidden="true">{'\u{1F321}\uFE0F'}</span>
          <b>{Math.round(hour?.temperature ?? weather.temperature)} {'\u00b0'}C</b>
        </div>
        <div>
          <span className="radar-wind" style={{ rotate: `${(hour?.windFrom ?? 0) + 180}deg` }} aria-hidden="true">{'\u2191'}</span>
          <b>{hour?.wind === undefined ? '\u2013' : beaufort(hour.wind)} Bft</b>
        </div>
      </div>
      <RadarMap weather={weather} frames={frames} shown={frame?.url} />
      <Timeline
        rain={timeline}
        failed={state.failed}
        index={index}
        playing={playing}
        onToggle={() => setPlaying(!playing)}
        onSeek={(next) => {
          setPlaying(false);
          setStep(next);
        }}
      />
      <figcaption className="credits">
        {t('Rain: KNMI')} {'\u00b7'} {t('Imagery: EOxCloudless by EOX (Copernicus Sentinel 2016 & 2017)')} {'\u00b7'} {t('Names: Kadaster')} {'\u00b7'} CC BY 4.0
      </figcaption>
    </figure>
  );
}

function Timeline(props: { rain: RadarState['rain']; failed?: boolean; index: number; playing: boolean; onToggle: () => void; onSeek: (index: number) => void }) {
  const { rain, index } = props;
  if (rain.length < 2) return (
    <div className="radar-timeline empty">
      {props.failed ? t('The rain forecast is not available right now. The panel tries again by itself.') : t('Loading rain…')}
    </div>
  );
  const start = Date.parse(rain[0]!.time);
  const span = Date.parse(rain.at(-1)!.time) - start;
  const percent = (time: number) => ((time - start) / span) * 100;
  // A light shower should not look like a downpour, so the scale starts at 2 mm/h.
  const top = Math.max(2, ...rain.map((r) => r.mmPerHour));
  const area = rain.map((r) => `${percent(Date.parse(r.time)) * 10},${100 - (r.mmPerHour / top) * 90}`).join(' ');
  const halfHours: number[] = [];
  for (let t = Math.ceil(start / 1_800_000) * 1_800_000; t <= start + span; t += 1_800_000) halfHours.push(t);
  const now = percent(Date.now());

  const seek = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    props.onSeek(Math.round(fraction * (rain.length - 1)));
  };

  return (
    <div className="radar-timeline">
      <button onClick={props.onToggle} aria-label={props.playing ? t('Pause') : t('Play')}>
        {props.playing ? '\u275A\u275A' : '\u25B6'}
      </button>
      <div
        className="radar-graph"
        role="slider"
        aria-label={t('Time')}
        aria-valuemin={0}
        aria-valuemax={rain.length - 1}
        aria-valuenow={index}
        aria-valuetext={clock(new Date(rain[index]!.time))}
        tabIndex={0}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          seek(event);
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) seek(event);
        }}
        onKeyDown={(event) => {
          const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
          if (by) props.onSeek(Math.min(rain.length - 1, Math.max(0, index + by)));
        }}
      >
        <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={`0,100 ${area} 1000,100`} />
        </svg>
        {halfHours.map((at) => (
          <span className="tick" key={at} style={{ left: `${percent(at)}%` }}>{clock(new Date(at))}</span>
        ))}
        {now >= 0 && now <= 100 && (
          <span className="now" style={{ left: `${now}%` }}>{t('NOW')}</span>
        )}
        <span className="cursor" style={{ left: `${percent(Date.parse(rain[index]!.time))}%` }} />
      </div>
    </div>
  );
}

function RadarMap({ weather, frames, shown }: { weather: Weather; frames: RadarState['frames']; shown: string | undefined }) {
  const home = project(weather.longitude, weather.latitude);
  const [center, setCenter] = useState(home);
  const [zoom, setZoom] = useState(10);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const box = useRef<HTMLDivElement>(null);
  const last = useRef<{ x: number; y: number }>(undefined);

  useEffect(() => {
    const element = box.current!;
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const world = 256 * 2 ** zoom;
  const place = (point: { x: number; y: number }) => ({
    left: (point.x - center.x) * world + size.width / 2,
    top: (point.y - center.y) * world + size.height / 2,
  });
  const rainBox = {
    ...place(corner.nw),
    width: (corner.se.x - corner.nw.x) * world,
    height: (corner.se.y - corner.nw.y) * world,
  };
  const tiles = tilesFor(center, zoom, size.width, size.height);
  const layer = (name: TileLayer) =>
    tiles.map((tile) => (
      <img
        key={`${name}/${zoom}/${tile.x}/${tile.y}`}
        className="radar-tile"
        src={`/api/radar/tile/${name}/${zoom}/${tile.x}/${tile.y}`}
        style={{ left: tile.left, top: tile.top }}
        alt=""
        draggable={false}
      />
    ));

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (!last.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const dx = event.clientX - last.current.x;
    const dy = event.clientY - last.current.y;
    last.current = { x: event.clientX, y: event.clientY };
    // Stay where there is rain data.
    const within = (value: number, from: number, to: number) => Math.min(to, Math.max(from, value));
    setCenter((c) => ({ x: within(c.x - dx / world, corner.nw.x, corner.se.x), y: within(c.y - dy / world, corner.nw.y, corner.se.y) }));
  };

  return (
    <div
      className="radar-map"
      ref={box}
      role="img"
      aria-label={t('Rain forecast map')}
      onPointerDown={(event) => {
        if ((event.target as Element).closest('button')) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        last.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerMove={drag}
    >
      {layer('satellite')}
      {/* All frames stay in the page, so the animation never flickers while loading. */}
      {frames.map((f) => (
        <img key={f.url} className="radar-rain" src={f.url} style={{ ...rainBox, visibility: f.url === shown ? 'visible' : 'hidden' }} alt="" draggable={false} />
      ))}
      {layer('labels')}
      <svg className="radar-pin" style={place(home)} viewBox="0 0 24 32" aria-hidden="true">
        <path d="M12 0C5.4 0 0 5.2 0 11.7 0 20.5 12 32 12 32s12-11.5 12-20.3C24 5.2 18.6 0 12 0z" fill="#1f6feb" />
        <path d="M12 5c-2.5 3.6-4 5.8-4 7.6a4 4 0 008 0c0-1.800-1.500-4-4-7.600z" fill="#fff" />
      </svg>
      <div className="radar-zoom">
        <button disabled={zoom === MAX_ZOOM} onClick={() => setZoom(zoom + 1)} aria-label={t('Zoom in')}>+</button>
        <button disabled={zoom === MIN_ZOOM} onClick={() => setZoom(zoom - 1)} aria-label={t('Zoom out')}>{'\u2212'}</button>
      </div>
    </div>
  );
}
