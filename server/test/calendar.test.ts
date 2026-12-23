import assert from 'node:assert/strict';
import { it } from 'node:test';
import { MockAudio } from '../src/adapters/mock/audio.ts';
import { MockLights } from '../src/adapters/mock/lights.ts';
import { ConfigStore } from '../src/core/config.ts';
import { Hub } from '../src/core/hub.ts';
import { SecretStore } from '../src/core/secrets.ts';
import { setupRoutes } from '../src/setup.ts';
import { eventsBetween, plainText } from '../src/adapters/calendar/ics.ts';
import { CalendarService, feedUrl, wrongGoogleAddress } from '../src/adapters/calendar/service.ts';

const ics = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events, 'END:VCALENDAR'].join('\r\n');
const event = (...lines: string[]) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');
const amsterdam = [
  'BEGIN:VTIMEZONE', 'TZID:Europe/Amsterdam',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'END:VTIMEZONE',
].join('\r\n');

it('writes out a weekly series with a skipped, a moved and a cancelled occurrence', () => {
  const feed = ics(
    amsterdam,
    event('UID:a', 'SUMMARY:Swimming', 'DTSTART;TZID=Europe/Amsterdam:20261007T160000', 'DTEND;TZID=Europe/Amsterdam:20261007T170000', 'RRULE:FREQ=WEEKLY', 'EXDATE;TZID=Europe/Amsterdam:20270106T160000'),
    event('UID:a', 'SUMMARY:Swimming (later)', 'RECURRENCE-ID;TZID=Europe/Amsterdam:20270113T160000', 'DTSTART;TZID=Europe/Amsterdam:20270113T180000', 'DTEND;TZID=Europe/Amsterdam:20270113T190000'),
    event('UID:a', 'SUMMARY:Swimming', 'STATUS:CANCELLED', 'RECURRENCE-ID;TZID=Europe/Amsterdam:20270120T160000', 'DTSTART;TZID=Europe/Amsterdam:20270120T160000', 'DTEND;TZID=Europe/Amsterdam:20270120T170000'),
  );
  const found = eventsBetween(feed, new Date('2026-12-28T00:00:00Z'), new Date('2027-01-28T00:00:00Z'), 'c');
  assert.deepEqual(found.map((e) => [e.title, e.start]), [
    ['Swimming', '2026-12-30T15:00:00.000Z'],
    ['Swimming (later)', '2027-01-13T17:00:00.000Z'],
    ['Swimming', '2027-01-27T15:00:00.000Z'],
  ]);
});

it('keeps all-day events as dates and leaves out what is over', () => {
  const feed = ics(
    event('UID:h', 'SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20261224', 'DTEND;VALUE=DATE:20261231'),
    event('UID:o', 'SUMMARY:Old', 'DTSTART:20260101T100000Z', 'DTEND:20260101T110000Z'),
  );
  const found = eventsBetween(feed, new Date('2026-12-28T00:00:00'), new Date('2027-01-28T00:00:00'), 'c');
  assert.deepEqual(found.map((e) => [e.title, e.start, e.end, e.allDay]), [['Holiday', '2026-12-24', '2026-12-31', true]]);
});

it('only accepts public https addresses', () => {
  assert.equal(feedUrl('webcal://calendar.google.com/x.ics'), 'https://calendar.google.com/x.ics');
  for (const bad of ['http://calendar.google.com/x.ics', 'https://192.168.1.1/x', 'https://localhost/x', 'https://[::1]/x', 'nonsense']) {
    assert.throws(() => feedUrl(bad), /iCal address/);
  }
});

it('keeps the known events when a feed fails, and never exposes its address', async () => {
  let up = true;
  const soon = new Date(Date.now() + 86_400_000).toISOString().replace(/[-:]|\.\d+/g, '');
  const service = new CalendarService(
    () => [{ id: 'c', name: 'Family', colour: '#4f8cff', url: 'https://example.com/secret.ics' }],
    async () => (up ? new Response(ics(event('UID:x', 'SUMMARY:Soon', `DTSTART:${soon}`, `DTEND:${soon}`))) : new Response('', { status: 500 })),
  );
  await service.refresh();
  up = false;
  await service.refresh();
  const snapshot = service.snapshot()!;
  assert.deepEqual([snapshot.events.length, snapshot.sources[0]!.online], [1, false]);
  assert.ok(!JSON.stringify(snapshot).includes('secret.ics'));
});

it('says which wrong Google address was pasted', () => {
  const google = 'https://calendar.google.com/calendar';
  // Holiday calendars only have a public address.
  assert.equal(wrongGoogleAddress(`${google}/ical/nl.dutch%23holiday%40group.v.calendar.google.com/public/basic.ics`), undefined);
  assert.match(wrongGoogleAddress(`${google}/embed?src=a%40b.com`)!, /embed link/);
  assert.match(wrongGoogleAddress(`${google}/u/0?cid=abc`)!, /Calendar itself/);
  assert.match(wrongGoogleAddress('https://apidata.googleusercontent.com/caldav/v2/x/events')!, /CalDAV/);
  assert.equal(wrongGoogleAddress(`${google}/ical/a%40b.com/private-0123abc/basic.ics`), undefined);
  assert.equal(wrongGoogleAddress('https://example.com/family.ics'), undefined);
});

it('edits a calendar, keeping the address when none is given', async () => {
  const secrets = new SecretStore();
  secrets.saveCalendars([{ id: 'c', name: 'Old', colour: '#000000', url: 'https://example.com/secret.ics' }]);
  const hub = new Hub(new MockLights(0), new MockAudio(0), new ConfigStore(), 1000, secrets);
  hub.calendar.refresh = async () => {};
  await setupRoutes(hub)['calendar/update']!({ calendarId: 'c', name: 'New', colour: '#4f8cff', url: '' });
  assert.deepEqual(secrets.calendars, [{ id: 'c', name: 'New', colour: '#4f8cff', url: 'https://example.com/secret.ics' }]);
  await assert.rejects(setupRoutes(hub)['calendar/update']!({ calendarId: 'c', name: 'New', colour: '#4f8cff', url: 'http://x.example' }), /iCal address/);
});

it('serves the details of an event separately, as plain text', async () => {
  const soon = new Date(Date.now() + 86_400_000).toISOString().replace(/[-:]|\.\d+/g, '');
  const feed = ics(
    event('UID:x', 'SUMMARY:Party', `DTSTART:${soon}`, `DTEND:${soon}`, 'DESCRIPTION:<p>Bring <b>cake</b></p>', 'ORGANIZER;CN=Alex:mailto:a@example.com', 'ATTENDEE:mailto:sam@example.com'),
  );
  const service = new CalendarService(() => [{ id: 'c', name: 'F', colour: '#000000', url: 'https://example.com/a.ics' }], async () => new Response(feed));
  await service.refresh();
  const [shown] = service.snapshot()!.events;
  assert.ok(!('details' in shown!));
  assert.deepEqual(service.details(shown!.id), { description: 'Bring cake', organizer: 'Alex', attendees: ['sam@example.com'] });
  assert.equal(service.details('unknown'), undefined);
  assert.equal(plainText('a<br>b &amp; c'), 'a\nb & c');
});
