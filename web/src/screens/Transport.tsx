import type { Speaker } from '../../../shared/model.ts';
import { t } from '../i18n.ts';
import { playedAt, stationBeside } from '../logic.ts';
import type { Hub } from '../useHub.ts';
import { NextIcon, PauseIcon, PlayIcon, PreviousIcon, StarIcon } from './icons.tsx';

type Props = { hub: Hub; speaker: Speaker };

function SkipButton({ hub, speaker, action }: Props & { action: 'previous' | 'next' }) {
  return (
    <button
      className="skip-button"
      aria-label={action === 'previous' ? t('Previous song') : t('Next song')}
      disabled={!speaker.transport?.[action]}
      onClick={() => hub.send({ type: 'speaker.playback', speakerId: speaker.id, action })}
    >
      {action === 'previous' ? <PreviousIcon /> : <NextIcon />}
    </button>
  );
}

/** Net radio: the saved stations either side, and a star that saves this one. */
function RadioControls({ hub, speaker }: Props) {
  const { stations, station } = speaker;
  if (!stations.length && !station) return null;
  const saved = stations.some((s) => s.name === station);
  const go = (step: 1 | -1) => {
    const num = stationBeside(stations, station, step);
    if (num !== undefined) hub.send({ type: 'speaker.set', speakerId: speaker.id, station: num });
  };
  // With nothing else to go to, the arrows would only restart this station.
  const stuck = stations.length === 0 || (stations.length === 1 && saved);

  return (
    <div className="play-controls">
      <button className="skip-button" aria-label={t('Previous station')} disabled={stuck} onClick={() => go(-1)}>
        <PreviousIcon />
      </button>
      {/* Removing is on the room screen, so a stray tap here cannot lose a station. */}
      <button
        className="play-button"
        aria-label={saved ? t('Saved as favourite') : t('Save this station')}
        aria-pressed={saved}
        onClick={() => !saved && station && hub.send({ type: 'speaker.favourite', speakerId: speaker.id })}
      >
        <StarIcon filled={saved} />
      </button>
      <button className="skip-button" aria-label={t('Next station')} disabled={stuck} onClick={() => go(1)}>
        <NextIcon />
      </button>
    </div>
  );
}

/** Play or pause, beside the song. Without a progress bar to flank, the skip buttons join it. */
export function PlayButton({ hub, speaker }: Props) {
  const transport = speaker.transport;
  if (speaker.online && speaker.power && speaker.input === 'net_radio') return <RadioControls hub={hub} speaker={speaker} />;
  if (!speaker.online || !speaker.power || !transport) return null;
  const timed = playedAt(transport, Date.now()) !== undefined;
  return (
    <div className="play-controls">
      {!timed && <SkipButton hub={hub} speaker={speaker} action="previous" />}
      <button
        className="play-button"
        aria-label={transport.playing ? t('Pause') : t('Play')}
        onClick={() => hub.send({ type: 'speaker.playback', speakerId: speaker.id, action: transport.playing ? 'pause' : 'play' })}
      >
        {transport.playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      {!timed && <SkipButton hub={hub} speaker={speaker} action="next" />}
    </div>
  );
}

const minutes = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** How far the song is, between the two skip buttons. Only for a speaker that reports it; the app renders every second, which moves it. */
export function SongProgress({ hub, speaker }: Props) {
  const transport = speaker.transport;
  if (!speaker.online || !speaker.power || !transport) return null;
  const played = playedAt(transport, Date.now());
  const duration = transport.duration;
  if (played === undefined || duration === undefined) return null;

  return (
    <div className="song-progress">
      <SkipButton hub={hub} speaker={speaker} action="previous" />
      <div className="song-time">
        <div className="song-bar" role="progressbar" aria-label={t('Song progress')} aria-valuemin={0} aria-valuemax={duration} aria-valuenow={Math.floor(played)}>
          <div style={{ width: `${(played / duration) * 100}%` }} />
        </div>
        <span>
          <span>{minutes(played)}</span>
          <span>{minutes(duration)}</span>
        </span>
      </div>
      <SkipButton hub={hub} speaker={speaker} action="next" />
    </div>
  );
}
