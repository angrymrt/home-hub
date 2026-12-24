import { useEffect, useState } from 'react';
import type { RadioMenu, RadioStep, Speaker } from '../../../shared/model.ts';
import { t } from '../i18n.ts';
import { post, type Hub } from '../useHub.ts';

/** The speaker's own radio menu: open folders until a station, and tap it to play. */
export function RadioBrowser({ hub, speaker, onClose }: { hub: Hub; speaker: Speaker; onClose: () => void }) {
  const [menu, setMenu] = useState<RadioMenu>();
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);

  const go = (step: RadioStep) => {
    setBusy(true);
    setFailed(false);
    post<RadioMenu>('/api/radio/menu', { speakerId: speaker.id, ...step }, 12_000)
      .then(setMenu)
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };
  useEffect(() => go({ top: true }), []);

  const saved = speaker.stations.some((s) => s.name === speaker.station);
  return (
    <main className="room radio-browser">
      <header>
        <button onClick={() => (menu && menu.depth > 0 ? go({ back: true }) : onClose())} disabled={busy && menu !== undefined}>
          ‹ {t('Back')}
        </button>
        <h1>{menu && menu.depth > 0 ? menu.title : t('Find station')}</h1>
        <button className="done" onClick={onClose}>{t('Done')}</button>
      </header>
      {/* What was picked, so it can be saved without going back. */}
      {speaker.power && speaker.input === 'net_radio' && speaker.station && (
        <p className="on-air">
          <span>
            {t('Now playing')}: <b>{speaker.station}</b>
          </span>
          <button disabled={saved} onClick={() => hub.send({ type: 'speaker.favourite', speakerId: speaker.id })}>
            {saved ? `★ ${t('Saved as favourite')}` : `☆ ${t('Save this station')}`}
          </button>
        </p>
      )}
      {failed && <p className="notice">{t('The radio menu did not load. Try again.')}</p>}
      {busy && <p className="note">{t('Loading…')}</p>}
      {menu && !busy && (
        <div className="radio-list">
          {menu.items.map((item) => (
            <button
              key={item.index}
              disabled={!item.folder && !item.playable}
              onClick={() => (item.folder ? go({ open: item.index }) : hub.send({ type: 'speaker.pick', speakerId: speaker.id, index: item.index }))}
            >
              <span>{item.playable && !item.folder ? '▶ ' : ''}{item.name}</span>
              {item.folder && <span aria-hidden="true">›</span>}
            </button>
          ))}
        </div>
      )}
      {menu && menu.total > 8 && (
        <footer>
          <button disabled={busy || menu.offset === 0} onClick={() => go({ offset: menu.offset - 8 })}>‹ {t('Previous page')}</button>
          <span className="note">{menu.offset + 1}–{Math.min(menu.total, menu.offset + 8)} / {menu.total}</span>
          <button disabled={busy || menu.offset + 8 >= menu.total} onClick={() => go({ offset: menu.offset + 8 })}>{t('Next page')} ›</button>
        </footer>
      )}
    </main>
  );
}
