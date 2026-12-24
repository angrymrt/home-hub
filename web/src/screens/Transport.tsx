import type { Speaker } from '../../../shared/model.ts';
import { t } from '../i18n.ts';
import { playedAt } from '../logic.ts';
import type { Hub } from '../useHub.ts';
import { NextIcon, PauseIcon, PlayIcon, PreviousIcon } from './icons.tsx';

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

/** Play or pause, beside the song. Without a progress bar to flank, the skip buttons join it. */
export function PlayButton({ hub, speaker }: Props) {
  const transport = speaker.transport;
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
