import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react';
import type { Speaker } from '../../../shared/model.ts';
import { t } from '../i18n.ts';
import { volumeAt } from '../logic.ts';
import type { Hub } from '../useHub.ts';

const SpeakerIcon = ({ muted }: { muted: boolean }) => (
  <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true">
    <path d="M3 9v6h4l5 5V4L7 9H3z" />
    {muted ? (
      <path d="M15 9l6 6M21 9l-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    ) : (
      <path d="M15 8.5a5 5 0 010 7M17.5 5.5a9 9 0 010 13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    )}
  </svg>
);

/** Android-style volume: a thick bar to tap or drag, with mute on the icon. */
export function VolumeBar({ hub, speaker, max }: { hub: Hub; speaker: Speaker; max: number }) {
  const disabled = !speaker.online;
  const level = Math.min(speaker.volume, max);
  const set = (volume: number) => {
    // While dragging, only send when the level actually changes. A new level also unmutes.
    if (volume !== speaker.volume || speaker.muted) hub.send({ type: 'speaker.set', speakerId: speaker.id, volume });
  };
  const fromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    // The stylesheet stands the bar up where there is room; up is then louder.
    set(box.height > box.width ? volumeAt(box.bottom - event.clientY, 0, box.height, max) : volumeAt(event.clientX, box.left, box.width, max));
  };
  const fromKey = (event: KeyboardEvent) => {
    const step = { ArrowRight: 3, ArrowUp: 3, ArrowLeft: -3, ArrowDown: -3 }[event.key];
    if (step) set(Math.min(max, Math.max(0, level + step)));
  };

  return (
    <div className={speaker.muted ? 'volume-bar muted' : 'volume-bar'}>
      <button
        disabled={disabled}
        aria-pressed={speaker.muted}
        aria-label={t('Mute {name}', { name: speaker.name })}
        onClick={() => hub.send({ type: 'speaker.set', speakerId: speaker.id, mute: !speaker.muted })}
      >
        <SpeakerIcon muted={speaker.muted} />
      </button>
      <div
        className="volume-track"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={t('Volume {name}', { name: speaker.name })}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={level}
        aria-disabled={disabled}
        onPointerDown={(event) => {
          if (disabled) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          fromPointer(event);
        }}
        onPointerMove={(event) => {
          if (!disabled && event.currentTarget.hasPointerCapture(event.pointerId)) fromPointer(event);
        }}
        onKeyDown={fromKey}
      >
        <div className="volume-fill" style={{ '--level': `${max ? (level / max) * 100 : 0}%` } as CSSProperties} />
        <span>{speaker.muted ? t('Muted') : speaker.volume}</span>
      </div>
    </div>
  );
}
