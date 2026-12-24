import assert from 'node:assert/strict';
import { it } from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import type { Command, CommandResult } from '../../shared/commands.ts';
import type { HubState } from '../../shared/model.ts';
import { CommandQueue, agendaOf, beaufort, dayLabel, dashboardOf, levelAt, moveTo, sizeFor, project, tilesFor, viewOf, volumeAt, sunState, isNight, pullProgress, countdown, onClock } from '../src/logic.ts';

const state: HubState = {
  rev: 1,
  rooms: [],
  lights: { a: { id: 'a', kind: 'room', name: 'A', online: true, on: false, brightness: 50, scenes: [] } },
  speakers: {},
  integrations: { lights: { online: true, mock: true }, audio: { online: true, mock: true } },
  settings: { maxVolume: 60, language: 'en', calendarEvents: 5, wasteIn: 'both', sunInBar: false, timerChoices: [1, 5, 10, 15] },
};

it('shows a tap at once, and the old value again once it is no longer pending', () => {
  assert.equal(viewOf(state, [{ type: 'lights.set', lightGroupId: 'a', on: true }]).lights.a!.on, true);
  assert.equal(viewOf(state, []).lights.a!.on, false);
});

function harness() {
  const sent: Command[] = [];
  const answers: ((ok: boolean) => void)[] = [];
  const queue = new CommandQueue(
    (command) => {
      sent.push(command);
      return new Promise<CommandResult>((done) =>
        answers.push((ok) => done(ok ? { ok, state } : { ok, error: 'nope', state })),
      );
    },
    () => {},
    () => {},
  );
  const slide = (brightness: number) => queue.send({ type: 'lights.set', lightGroupId: 'a', brightness });
  return { queue, sent, answers, slide };
}

it('sends only the newest value after the one in flight', async () => {
  const { queue, sent, answers, slide } = harness();
  [10, 20, 30].forEach(slide);
  answers[0]!(true);
  await tick();
  answers[1]!(true);
  await tick();
  assert.deepEqual(sent.map((c) => c.type === 'lights.set' && c.brightness), [10, 30]);
  assert.deepEqual(queue.pending(), []);
});

it('drops the queued value when a command fails', async () => {
  const { queue, sent, answers, slide } = harness();
  [10, 20].forEach(slide);
  answers[0]!(false);
  await tick();
  assert.equal(sent.length, 1);
  assert.deepEqual(queue.pending(), []);
});

it('maps a touch on the dimmer to a brightness, clamped at both ends', () => {
  assert.deepEqual([50, 100, 200, 300, 350].map((y) => levelAt(y, 100, 200)), [100, 100, 50, 1, 1]);
});

it('puts a zone inside its room, and gives it a tile when the room is hidden', () => {
  const room = (id: string, parentId?: string, hidden = false) => ({ id, name: id, parentId, hidden, size: { w: 1, h: 3 }, speakerIds: [] });
  const layout = (hideLiving: boolean) =>
    dashboardOf([room('living', undefined, hideLiving), room('table', 'living'), room('downstairs')]).map((t) => [
      t.room.id,
      t.zones.map((z) => z.id),
    ]);
  assert.deepEqual(layout(false), [['living', ['table']], ['downstairs', []]]);
  assert.deepEqual(layout(true), [['table', []], ['downstairs', []]]);
});

it('maps a touch on the volume bar to a level no louder than the limit', () => {
  assert.deepEqual([50, 100, 200, 300, 400].map((x) => volumeAt(x, 100, 200, 60)), [0, 0, 30, 60, 60]);
});

it('lays out the map tiles that cover the view', () => {
  const centre = project(0, 0);
  assert.deepEqual(centre, { x: 0.5, y: 0.5 });
  const tiles = tilesFor(centre, 1, 512, 512);
  assert.deepEqual(tiles.map((t) => [t.x, t.y, t.left, t.top]), [[0, 0, 0, 0], [0, 1, 0, 256], [1, 0, 256, 0], [1, 1, 256, 256]]);
});

it('turns km/h into Beaufort', () => {
  assert.deepEqual([0, 5, 22, 29, 120].map(beaufort), [0, 1, 4, 5, 12]);
});

it('names a collection day relative to today', () => {
  const now = new Date(2026, 11, 31, 22);
  assert.deepEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-04'].map((d) => dayLabel(d, now)), [undefined, 'Today', 'Tomorrow', 'Monday']);
});

it('mixes waste days into the agenda and drops what is over', () => {
  const calendar = {
    mock: false,
    sources: [{ id: 'c', name: 'Family', colour: '#111111', online: true }],
    events: [
      { id: 'past', calendarId: 'c', title: 'Past', allDay: false, start: '2026-12-23T08:00:00', end: '2026-12-23T09:00:00' },
      { id: 'later', calendarId: 'c', title: 'Dentist', allDay: false, start: '2026-12-24T09:00:00', end: '2026-12-24T10:00:00' },
    ],
  };
  const items = agendaOf(calendar, [{ date: '2026-12-24', title: 'Paper', colour: '#222222' }], new Date('2026-12-23T12:00:00'));
  assert.deepEqual(items.map((i) => [i.title, i.colour]), [['Paper', '#222222'], ['Dentist', '#111111']]);
});

it('knows where the sun is, by day and by night', () => {
  const days = [
    { date: '2026-12-23', sunrise: '08:00', sunset: '16:00' },
    { date: '2026-12-24', sunrise: '08:01', sunset: '16:01' },
  ];
  const at = (hour: number) => sunState(days, new Date(2026, 11, 23, hour))!;
  assert.deepEqual([at(12).isDay, at(12).progress], [true, 0.5]);
  assert.deepEqual([at(0).isDay, at(0).progress, at(0).to, at(0).tomorrow], [false, 0.5, '08:00', false]);
  assert.deepEqual([at(20).progress, at(20).from, at(20).to, at(20).tomorrow], [0.25, '16:00', '08:01', true]);
});

it('drags a tile to the place of another, in either direction', () => {
  assert.deepEqual(moveTo(['a', 'b', 'c'], 'a', 'c'), ['b', 'c', 'a']);
  assert.deepEqual(moveTo(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b']);
  assert.deepEqual(moveTo(['a', 'b'], 'a', 'gone'), ['a', 'b']);
});

it('turns a dragged corner into a size that fits the grid', () => {
  assert.deepEqual([sizeFor(0.2, 0.4), sizeFor(2.4, 2.6), sizeFor(9, 9)], [{ w: 1, h: 1 }, { w: 2, h: 3 }, { w: 4, h: 6 }]);
});

it('night runs from midnight until 7:00', () => {
  const at = (hours: number, minutes = 0) => isNight(new Date(2026, 0, 5, hours, minutes));
  assert.deepEqual([at(23, 59), at(0), at(6, 59), at(7)], [false, true, true, false]);
});

it('refreshes only on a downward pull from the top edge', () => {
  const pull = (x: number, y: number, dx: number, dy: number) => pullProgress({ x, y }, { x: x + dx, y: y + dy }) >= 1;
  assert.deepEqual([pull(400, 20, 10, 200), pull(400, 300, 0, 200), pull(400, 20, 300, 200), pull(400, 20, 0, 100)], [true, false, false, false]);
});

it('counts down, rounding up', () => {
  assert.deepEqual([countdown(245_000), countdown(400), countdown(-5), countdown(3_720_000)], ['4:05', '0:01', '0:00', '1:02:00']);
});

it('tells the clock screen about radio and Spotify, also through a linked speaker', () => {
  const speaker = { id: 'a', online: true, power: true, input: 'net_radio', station: 'Jazz FM', nowPlaying: { title: 'A Song', artist: 'Jazz FM' } };
  const spotify = { ...speaker, id: 'b', input: 'spotify', station: undefined, nowPlaying: { title: 'Tune', artist: 'Band' } };
  const speakers = { a: speaker, b: spotify, c: { ...speaker, id: 'c', linkedTo: 'b' }, d: { ...speaker, power: false }, e: { ...speaker, input: 'tv' } } as unknown as HubState['speakers'];
  const shown = ['a', 'b', 'c', 'd', 'e', undefined].map((id) => {
    const found = onClock(speakers, id);
    return found && [found.title, found.detail];
  });
  assert.deepEqual(shown, [['A Song', 'Jazz FM'], ['Tune', 'Band'], ['Tune', 'Band'], undefined, undefined, undefined]);
});
