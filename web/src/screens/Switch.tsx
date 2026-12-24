import { t } from '../i18n.ts';

type Props = { on: boolean; disabled?: boolean; label: string; music?: boolean; text?: string; onToggle: (on: boolean) => void };

/** The one on/off control: always at the top right of what it switches. */
export function Switch({ on, disabled, label, music, text, onToggle }: Props) {
  return (
    <button className={['switch', on && 'on', music && 'music-switch'].filter(Boolean).join(' ')} role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onToggle(!on)}>
      <b>{text ?? (on ? t('ON') : t('OFF'))}</b>
    </button>
  );
}
