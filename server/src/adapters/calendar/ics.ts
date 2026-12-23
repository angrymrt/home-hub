// Turns an iCal feed into the events of a time window, with repeating events written out.
import ICAL from 'ical.js';
import type { CalendarEvent, EventDetails } from '../../../../shared/model.ts';

type Occurrence = { item: ICAL.Event; startDate: ICAL.Time; endDate: ICAL.Time };

export type StoredEvent = CalendarEvent & { details: EventDetails };

const entities: Record<string, string> = { '&nbsp;': ' ', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' };

/** Google writes descriptions as HTML; the panel shows plain text. */
export function plainText(html: string): string {
  return html
    .replace(/<(br|\/p|\/li|\/div)[^>]*>/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&(nbsp|lt|gt|quot|#39|amp);/g, (entity) => entities[entity]!)
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 4000);
}

/** The name of a person in the feed, or else the e-mail address. */
const person = (property: ICAL.Property): string =>
  String(property.getParameter('cn') ?? property.getFirstValue()).replace(/^mailto:/i, '');

function detailsOf(component: ICAL.Component): EventDetails {
  const organizer = component.getFirstProperty('organizer');
  return {
    description: plainText(String(component.getFirstPropertyValue('description') ?? '')) || undefined,
    organizer: organizer ? person(organizer) : undefined,
    attendees: component.getAllProperties('attendee').slice(0, 50).map(person),
  };
}

/** All-day events stay plain dates; timed ones become an exact moment. */
const stamp = (time: ICAL.Time) => (time.isDate ? time.toString() : time.toJSDate().toISOString());

export function eventsBetween(ics: string, from: Date, to: Date, calendarId: string): StoredEvent[] {
  const root = new ICAL.Component(ICAL.parse(ics));
  const series = new Map<string, { main?: ICAL.Component; changes: ICAL.Component[] }>();
  for (const component of root.getAllSubcomponents('vevent')) {
    const uid = String(component.getFirstPropertyValue('uid'));
    const entry = series.get(uid) ?? { changes: [] };
    if (component.hasProperty('recurrence-id')) entry.changes.push(component);
    else entry.main = component;
    series.set(uid, entry);
  }

  const events: StoredEvent[] = [];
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
      details: detailsOf(item.component),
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
