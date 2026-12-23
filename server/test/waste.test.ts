import assert from 'node:assert/strict';
import { it } from 'node:test';
import { WasteService, dayOf } from '../src/adapters/waste/ximmio.ts';

const address = { id: '42', community: 'Parkwijk', label: 'Demo street 1' };
const day = (n: number) => dayOf(Date.now() + n * 86_400_000);
const calendar = {
  dataList: [
    { _pickupTypeText: 'PAPER', pickupDates: [`${day(8)}T00:00:00`, `${day(-1)}T00:00:00`] },
    { _pickupTypeText: 'GREEN', pickupDates: [`${day(1)}T00:00:00`, `${day(8)}T00:00:00`] },
  ],
};

it('shows nothing and asks nothing until an address is chosen', async () => {
  const service = new WasteService(() => undefined, () => assert.fail('no request expected'));
  await service.refresh();
  assert.equal(service.snapshot(), undefined);
});

it('groups collections per day, drops past ones, and keeps them when the service fails', async () => {
  let up = true;
  const service = new WasteService(() => address, async () => (up ? Response.json(calendar) : new Response('', { status: 500 })));
  await service.refresh();
  assert.deepEqual(service.snapshot()!.pickups, [
    { date: day(1), types: ['GREEN'] },
    { date: day(8), types: ['PAPER', 'GREEN'] },
  ]);
  up = false;
  await service.refresh();
  assert.deepEqual([service.snapshot()!.pickups.length, service.snapshot()!.online], [2, false]);
});

it('looks up an address the way the calendar expects', async () => {
  let sent: any;
  const service = new WasteService(() => undefined, async (_url, init) => {
    sent = JSON.parse(String(init!.body));
    return Response.json({ dataList: [{ UniqueId: 7, Community: 'Parkwijk', Street: 'Demo street', HouseNumber: '1', HouseLetter: 'A' }] });
  });
  assert.deepEqual(await service.find('1234AB', 1), [{ id: '7', community: 'Parkwijk', label: 'Demo street 1A' }]);
  assert.deepEqual([sent.postCode, sent.houseNumber], ['1234AB', '1']);
});
