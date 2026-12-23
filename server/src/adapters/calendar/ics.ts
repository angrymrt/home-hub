// Turns an iCal feed into the events of a time window, with repeating events written out.
import ICAL from 'ical.js';
import type { CalendarEvent } from '../../../../shared/model.ts';

type Occurrence = { item: ICAL.Event; startDate: ICAL.Time; endDate: ICAL.Time };

/** All-day events stay plain dates; timed ones become an exact moment. */
const stamp = (time: ICAL.Time) => (time.isDate ? time.toString() : time.toJSDate().toISOString());

export function eventsBetween(ics: string, from: Date, to: Date, calendarId: string): CalendarEvent[] {
  const root = new ICAL.Component(ICAL.parse(ics));
  const series = new Map<string, { main?: ICAL.Component; changes: ICAL.Component[] }>();
  for (const component of root.getAllSubcomponents('vevent')) {
    const uid = String(component.getFirstPropertyValue('uid'));
    const entry = series.get(uid) ?? { changes: [] };
    if (component.hasProperty('recurrence-id')) entry.changes.push(component);
    else entry.main = component;
    series.set(uid, entry);
  }

  const events: CalendarEvent[] = [];
  const add = ({ item, startDate, endDate }: Occurrence) => {
    const start = startDate.toJSDate();
    if (start >= to || endDate.toJSDate() <= from) return;
    if (item.component.getFirstPropertyValue('status') === 'CANCELLED') return;
    events.push({
      id: `${calendarId}:${item.uid}:${stamp(startDate)}`,
      calendarId,
      title: item.summary || '',
      location: item.location || undefined,
      start: stamp(startDate),
      end: stamp(endDate),
      allDay: startDate.isDate,
    });
  };

  for (const { main, changes } of series.values()) {
    // A changed occurrence whose series is not in the feed stands on its own.
    if (!main) {
      for (const change of changes) {
        const item = new ICAL.Event(change);
        add({ item, startDate: item.startDate, endDate: item.endDate });
      }
      continue;
    }
    const event = new ICAL.Event(main, { strictExceptions: true, exceptions: changes });
    if (!event.isRecurring()) {
      add({ item: event, startDate: event.startDate, endDate: event.endDate });
      continue;
    }
    const iterator = event.iterator();
    // The cap guards against a rule that never reaches the window.
    for (let i = 0, next = iterator.next(); next && i < 20_000; i++, next = iterator.next()) {
      if (next.toJSDate() >= to) break;
      add(event.getOccurrenceDetails(next));
    }
  }
  return events;
}
