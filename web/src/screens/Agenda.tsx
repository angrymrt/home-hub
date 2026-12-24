import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { EventDetails, HubState } from '../../../shared/model.ts';
import { locale, t } from '../i18n.ts';
import { agendaOf, dayLabel, type AgendaItem } from '../logic.ts';
import { clock } from './format.ts';
import { wasteEntries } from './Waste.tsx';

const itemsOf = (state: HubState, now: Date) =>
  agendaOf(state.calendar, state.settings.wasteIn === 'bar' ? [] : wasteEntries(state.waste), now);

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

const Event = ({ item, when, onOpen }: { item: AgendaItem; when: string; onOpen?: () => void }) => {
  // Without onOpen it sits inside another button, which may not contain a button.
  const Tag = onOpen ? 'button' : 'div';
  return (
    <Tag className="event" onClick={onOpen}>
      <i style={{ background: item.colour }} />
      <span>
        <b>{item.title}</b>
        <small>{when}</small>
      </span>
    </Tag>
  );
};

/** Everything known about one event, on top of the screen. */
function Details({ item, state, now, onClose }: { item: AgendaItem; state: HubState; now: Date; onClose: () => void }) {
  const [details, setDetails] = useState<EventDetails>();
  const source = state.calendar?.sources.find((s) => s.id === item.calendarId);

  useEffect(() => {
    if (!item.calendarId) return;
    fetch(`/api/calendar/event/${encodeURIComponent(item.id)}`)
      .then((response) => (response.ok ? response.json() : undefined))
      .then(setDetails)
      .catch(() => {});
  }, [item.id, item.calendarId]);

  // Do not leave it open on a panel nobody is looking at.
  useEffect(() => {
    const timer = window.setTimeout(onClose, 90_000);
    return () => window.clearTimeout(timer);
  }, []);

  const day = item.start.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
  return createPortal(
    <div className="overlay" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="details" role="dialog" aria-label={item.title}>
        <h2>{item.title}</h2>
        <p>
          <b>{dayName(item.start, now)}</b> {'\u00b7'} {day}
          <br />
          {time(item)}
        </p>
        {item.location && <p>{'\u{1F4CD}'} {item.location}</p>}
        {details?.description && <p className="description">{details.description}</p>}
        {details && details.attendees.length > 0 && (
          <p>
            <small>{t('Who')}</small>
            {details.attendees.join(', ')}
          </p>
        )}
        {details?.organizer && (
          <p>
            <small>{t('Organiser')}</small>
            {details.organizer}
          </p>
        )}
        <p>
          <small>{t('Calendar')}</small>
          <span className="dot" style={{ background: item.colour }} />
          {source?.name}
        </p>
        <button onClick={onClose}>{t('Close')}</button>
      </div>
    </div>,
    document.body,
  );
}

type TileProps = { state: HubState; now: Date; open: () => void; openWaste: () => void; small?: boolean };

export function CalendarTile({ state, now, open, openWaste, small }: TileProps) {
  const items = itemsOf(state, now).slice(0, small ? 1 : state.settings.calendarEvents);
  const [selected, setSelected] = useState<AgendaItem>();
  // A collection day has its own screen; an event shows its details.
  const select = (item: AgendaItem) => (item.calendarId ? setSelected(item) : openWaste());
  const events = items.map((item) => (
    <Event
      key={item.id}
      item={item}
      when={`${dayName(item.start, now)} \u00b7 ${time(item)}`}
      onOpen={small ? undefined : () => select(item)}
    />
  ));

  if (small) {
    return (
      <article className="small-tile">
        <button className="small-main" onClick={items[0] && !items[0].calendarId ? openWaste : open}>
          {events.length ? events : <b>{t('Nothing planned.')}</b>}
        </button>
      </article>
    );
  }
  return (
    <article className="tile">
      <div className="tile-head">
        <button className="tile-title" onClick={open}>
          <h2>{t('Calendar')}</h2>
          <span aria-hidden="true">{'\u203a'}</span>
        </button>
      </div>
      <div className="agenda">{events.length ? events : <p className="note">{t('Nothing planned.')}</p>}</div>
      {selected && <Details item={selected} state={state} now={now} onClose={() => setSelected(undefined)} />}
    </article>
  );
}

type ScreenProps = { state: HubState; now: Date; onBack: () => void; openWaste: () => void };

export function AgendaScreen({ state, now, onBack, openWaste }: ScreenProps) {
  const [selected, setSelected] = useState<AgendaItem>();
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
              <Event
                key={item.id}
                item={item}
                when={item.location ? `${time(item)} \u00b7 ${item.location}` : time(item)}
                onOpen={() => (item.calendarId ? setSelected(item) : openWaste())}
              />
            ))}
          </section>
        );
      })}
      {selected && <Details item={selected} state={state} now={now} onClose={() => setSelected(undefined)} />}
    </main>
  );
}
