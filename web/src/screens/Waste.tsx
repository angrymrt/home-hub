import type { Waste } from '../../../shared/model.ts';
import { locale, t } from '../i18n.ts';
import { dayLabel } from '../logic.ts';

const kinds: Record<string, [label: string, colour: string]> = {
  GREEN: ['Garden & food', '#4caf50'],
  PAPER: ['Paper', '#3d8bfd'],
  BULKYRESTWASTE: ['Residual & plastic', '#8a94a6'],
  GREY: ['Residual', '#8a94a6'],
  PACKAGES: ['Packaging', '#f59e0b'],
  PLASTIC: ['Plastic', '#f59e0b'],
  TREE: ['Christmas trees', '#2e7d32'],
};
const kind = (id: string): [string, string] =>
  kinds[id] ?? [id.charAt(0) + id.slice(1).toLowerCase(), '#8a94a6'];

const Bin = ({ colour }: { colour: string }) => (
  <svg viewBox="0 0 24 24" width="30" height="30" fill={colour} aria-hidden="true">
    <path d="M9 2h6l1 2h4v2H4V4h4l1-2zM5 8h14l-1.3 13a1 1 0 01-1 .9H7.3a1 1 0 01-1-.9L5 8z" />
  </svg>
);

/** The next collection that has not passed. */
export const nextPickup = (waste: Waste, now: Date) => waste.pickups.find((p) => dayLabel(p.date, now) !== undefined);

/** "Today" and "Tomorrow" are translated; weekdays and dates already come in the language. */
const whenText = (label: string) => (label === 'Today' ? t('Today') : label === 'Tomorrow' ? t('Tomorrow') : label);

/** Collection days as agenda entries. */
export const wasteEntries = (waste: Waste | undefined) =>
  (waste?.pickups ?? []).map((p) => ({
    date: p.date,
    title: p.types.map((type) => t(kind(type)[0])).join(' + '),
    colour: kind(p.types[0]!)[1],
  }));

/** On the home and idle screens. The day before, it stands out as a reminder. */
export function WasteWidget({ waste, now, onOpen }: { waste: Waste; now: Date; onOpen?: () => void }) {
  const next = nextPickup(waste, now);
  if (!next) return null;
  const when = dayLabel(next.date, now, locale())!;
  const soon = when === 'Tomorrow';
  const Tag = onOpen ? 'button' : 'div';
  return (
    <Tag className={soon ? 'waste soon' : 'waste'} onClick={onOpen}>
      {next.types.map((type) => (
        <Bin key={type} colour={kind(type)[1]} />
      ))}
      <span>
        <b>{soon ? t('Out tonight') : whenText(when)}</b>
        <span>
          {next.types.map((type) => t(kind(type)[0])).join(' + ')}
          {waste.mock && ` (${t('demo')})`}
        </span>
      </span>
    </Tag>
  );
}

export function WasteScreen({ waste, now, onBack }: { waste: Waste; now: Date; onBack: () => void }) {
  return (
    <main className="room">
      <header>
        <button onClick={onBack}>{'\u2039'} {t('Back')}</button>
        <h1>{t('Waste collection')}</h1>
        <span className="note">
          {waste.address}
          {!waste.online && ` \u00b7 ${t('not updated')}`}
        </span>
      </header>
      <section className="pickups">
        {waste.pickups.map((pickup) => {
          const when = dayLabel(pickup.date, now, locale());
          if (!when) return null;
          return (
            <div className="pickup" key={pickup.date}>
              <b>{whenText(when)}</b>
              <span className="note">
                {new Date(`${pickup.date}T12:00:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })}
              </span>
              <span className="bins">
                {pickup.types.map((type) => (
                  <span key={type}>
                    <Bin colour={kind(type)[1]} /> {t(kind(type)[0])}
                  </span>
                ))}
              </span>
            </div>
          );
        })}
      </section>
    </main>
  );
}
