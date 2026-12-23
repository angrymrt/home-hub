import type { HubState } from '../../../shared/model.ts';
import { locale, t } from '../i18n.ts';
import { agendaOf, dayLabel, type AgendaItem } from '../logic.ts';
import { clock } from './format.ts';
import { wasteEntries } from './Waste.tsx';

const itemsOf = (state: HubState, now: Date) => agendaOf(state.calendar, wasteEntries(state.waste), now);

const shortDate = (d: Date) => d.toLocaleDateString(locale(), { day: 'numeric', month: 'short' });

/** "Today", "Tomorrow", a weekday or a date; something already running counts as today. */
function dayName(start: Date, now: Date): string {
  const day = (start < now ? now : start).toLocaleDateString('sv-SE');
  const label = dayLabel(day, now, locale())!;
  return label === 'Today' ? t('Today') : label === 'Tomorrow' ? t('Tomorrow') : label;
}

function time(item: AgendaItem): string {
  if (!item.allDay) return `${clock(item.start)} \u2013 ${clock(item.end)}`;
  const last = new Date(item.end);
  last.setDate(last.getDate() - 1);
  return last > item.start ? t('Until {date}', { date: shortDate(last) }) : t('All day');
}

const Event = ({ item, when }: { item: AgendaItem; when: string }) => (
  <div className="event">
    <i style={{ background: item.colour }} />
    <span>
      <b>{item.title}</b>
      <small>{when}</small>
    </span>
  </div>
);

export function CalendarTile({ state, now, open, small }: { state: HubState; now: Date; open: () => void; small?: boolean }) {
  const items = itemsOf(state, now).slice(0, small ? 1 : state.settings.calendarEvents);
  const events = items.map((item) => (
    <Event key={item.id} item={item} when={`${dayName(item.start, now)} \u00b7 ${time(item)}`} />
  ));

  if (small) {
    return (
      <article className="small-tile">
        <button className="small-main" onClick={open}>
          {events.length ? events : <b>{t('Nothing planned.')}</b>}
        </button>
      </article>
    );
  }
  return (
    <article className="tile">
      <button className="tile-title" onClick={open}>
        <h2>{t('Calendar')}</h2>
        <span aria-hidden="true">{'\u203a'}</span>
      </button>
      <div className="agenda">{events.length ? events : <p className="note">{t('Nothing planned.')}</p>}</div>
      <button className="more" onClick={open}>{t('More')}</button>
    </article>
  );
}

export function AgendaScreen({ state, now, onBack }: { state: HubState; now: Date; onBack: () => void }) {
  const days = new Map<string, AgendaItem[]>();
  for (const item of itemsOf(state, now)) {
    const shown = item.start < now ? now : item.start;
    const key = shown.toLocaleDateString('sv-SE');
    days.set(key, [...(days.get(key) ?? []), item]);
  }
  return (
    <main className="room agenda-screen">
      <header>
        <button onClick={onBack}>{'\u2039'} {t('Back')}</button>
        <h1>{t('Calendar')}</h1>
        <span className="note">
          {state.calendar?.sources.map((s) => (
            <span key={s.id}>
              <span style={{ color: s.colour }}>{'\u25cf'}</span> {s.name}
              {!s.online && ` (${t('offline')})`}{' '}
            </span>
          ))}
        </span>
      </header>
      {days.size === 0 && <p>{t('Nothing planned.')}</p>}
      {[...days].map(([key, items]) => {
        const date = new Date(`${key}T12:00:00`);
        return (
          <section className="agenda-day" key={key}>
            <h2>
              {dayName(date, now)} <span className="note">{shortDate(date)}</span>
            </h2>
            {items.map((item) => (
              <Event key={item.id} item={item} when={item.location ? `${time(item)} \u00b7 ${item.location}` : time(item)} />
            ))}
          </section>
        );
      })}
    </main>
  );
}
