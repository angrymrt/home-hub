import { useState, type FormEvent } from 'react';
import type { FoundDevice, HubState, WasteMatch } from '../../../shared/model.ts';
import { dashboardOf, moveTile } from '../logic.ts';
import { post, type Hub } from '../useHub.ts';

export function Setup({ hub, state, onBack }: { hub: Hub; state: HubState; onBack: () => void }) {
  const [bridges, setBridges] = useState<FoundDevice[]>();
  const [speakers, setSpeakers] = useState<FoundDevice[]>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [town, setTown] = useState('');
  const [postcode, setPostcode] = useState('');
  const [houseNumber, setHouseNumber] = useState('');
  const [homes, setHomes] = useState<WasteMatch[]>();
  const [address, setAddress] = useState('');
  const [speakerAddress, setSpeakerAddress] = useState('');
  const [places, setPlaces] = useState<{ name: string; region: string; latitude: number; longitude: number }[]>();
  const [settings, setSettings] = useState(state.settings);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    try {
      await work();
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const call = <T,>(route: string, body: unknown = {}) => post<T>(`/api/setup/${route}`, body, 30_000);

  const addRoom = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await call('rooms/add', { name: roomName });
      setRoomName('');
    });
  };
  const hueRooms = new Set(Object.keys(state.lights));
  // Rooms with a tile come first, in dashboard order; hidden ones and zones shown as buttons follow.
  const tiles = dashboardOf(state.rooms).map((t) => t.room);
  // Large and small tiles are placed separately, so the arrows move within their own kind.
  const large = tiles.filter((r) => !r.small).map((r) => r.id);
  const small = tiles.filter((r) => r.small).map((r) => r.id);
  const position = (id: string) => (large.includes(id) ? large.indexOf(id) : small.includes(id) ? large.length + small.indexOf(id) : Infinity);
  const listed = [...state.rooms].sort((a, b) => position(a.id) - position(b.id) || 0);
  const move = (id: string, kind: string[], step: -1 | 1) =>
    run(async () => void (await call('rooms/order', { ids: moveTile(state.rooms.map((r) => r.id), kind, id, step) })));

  return (
    <main className="room setup">
      <header>
        <button onClick={onBack}>‹ Back</button>
        <h1>Setup</h1>
      </header>
      <p role="status">{busy ? 'Working…' : message}</p>
      <div className="columns">
        <section className="card">
          <h2>Hue Bridge {state.integrations.lights.mock && <em>Demo</em>}</h2>
          <p>{state.integrations.lights.online ? 'Connected.' : (state.integrations.lights.detail ?? 'Connecting…')}</p>
          <button disabled={busy} onClick={() => run(async () => setBridges(await call('lights/discover')))}>
            Search for bridge
          </button>
          {bridges?.length === 0 && <p>No bridge found. Type its address below.</p>}
          <form
            className="row"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => setBridges([await call<FoundDevice>('lights/probe', { address: address.trim() })]));
            }}
          >
            <input value={address} maxLength={15} inputMode="decimal" placeholder="Bridge IP address" onChange={(e) => setAddress(e.target.value)} />
            <button disabled={busy || !address.trim()}>Check</button>
          </form>
          {bridges?.map((bridge) => (
            <div className="row" key={bridge.id}>
              <span>{bridge.name} ({bridge.address})</span>
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const result = await call<{ message: string }>('lights/pair', { deviceId: bridge.id });
                    setMessage(result.message);
                  })
                }
              >
                Pair
              </button>
            </div>
          ))}
          <h2>Yamaha speakers {state.integrations.audio.mock && <em>Demo</em>}</h2>
          {!state.integrations.audio.online && <p>{state.integrations.audio.detail}</p>}
          <button disabled={busy} onClick={() => run(async () => setSpeakers(await call('audio/discover')))}>
            Search for speakers
          </button>
          {speakers?.length === 0 && <p>No speakers found. Type an address below.</p>}
          {speakers?.map((found) => (
            <div className="row" key={found.id}>
              <span className="name">{found.name} ({found.address})</span>
              {!state.integrations.audio.mock &&
                (found.added || Object.keys(state.speakers).some((id) => id.startsWith(`${found.id}:`)) ? (
                  <span>Added</span>
                ) : (
                  <button disabled={busy} onClick={() => run(async () => void (await call('audio/add', { deviceId: found.id })))}>
                    Add
                  </button>
                ))}
            </div>
          ))}
          <form
            className="row"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => setSpeakers([await call<FoundDevice>('audio/probe', { address: speakerAddress.trim() })]));
            }}
          >
            <input value={speakerAddress} maxLength={15} inputMode="decimal" placeholder="Speaker IP address" onChange={(e) => setSpeakerAddress(e.target.value)} />
            <button disabled={busy || !speakerAddress.trim()}>Check</button>
          </form>
          {!state.integrations.audio.mock &&
            Object.values(state.speakers)
              .filter((speaker) => speaker.id.endsWith(':main'))
              .map((speaker) => (
                <div className="row" key={speaker.id}>
                  <span className="name">{speaker.name}{!speaker.online && ' (offline)'}</span>
                  <button disabled={busy} onClick={() => run(async () => void (await call('audio/remove', { deviceId: speaker.id.split(':')[0] })))}>
                    Remove
                  </button>
                </div>
              ))}
        </section>

        <section className="card rooms">
          <h2>Rooms</h2>
          {listed.length > 0 && (
            <p className="note">Arrows change the order on the dashboard; Large or Small sets the tile size. "All off" still includes hidden rooms.</p>
          )}
          {listed.map((room) => {
            const kind = room.small ? small : large;
            const place = kind.indexOf(room.id);
            return (
              <div className="room-row" key={room.id}>
                <span className="name">{room.name}{room.zone && ' (zone)'}</span>
                {place >= 0 && (
                  <>
                    <button disabled={busy || place === 0} onClick={() => move(room.id, kind, -1)} aria-label={`Move ${room.name} up`}>▲</button>
                    <button disabled={busy || place === kind.length - 1} onClick={() => move(room.id, kind, 1)} aria-label={`Move ${room.name} down`}>▼</button>
                    <button
                      onClick={() => run(async () => void (await call('rooms/size', { roomId: room.id, small: !room.small })))}
                    >
                      {room.small ? 'Small' : 'Large'}
                    </button>
                  </>
                )}
                <button
                  className={room.hidden ? 'visibility' : 'visibility on'}
                  aria-pressed={!room.hidden}
                  onClick={() => run(async () => void (await call('rooms/visibility', { roomId: room.id, hidden: !room.hidden })))}
                >
                  {room.hidden ? 'Hidden' : 'Shown'}
                </button>
              </div>
            );
          })}
          {Object.values(state.speakers).map((speaker) => (
            <label className="row" key={speaker.id}>
              {speaker.name} speaker is in
              <select
                value={state.rooms.find((r) => r.speakerIds.includes(speaker.id))?.id ?? ''}
                onChange={(e) =>
                  run(async () => void (await call('speakers/assign', { speakerId: speaker.id, roomId: e.target.value })))
                }
              >
                {state.rooms.map((room) => (
                  <option key={room.id} value={room.id}>{room.name}</option>
                ))}
              </select>
            </label>
          ))}
          {state.rooms.filter((r) => r.id.startsWith('extra-') && !hueRooms.has(r.id)).map((room) => (
            <div className="row" key={room.id}>
              <span>{room.name}</span>
              <button onClick={() => run(async () => void (await call('rooms/remove', { roomId: room.id })))}>Remove</button>
            </div>
          ))}
          <form className="row" onSubmit={addRoom}>
            <input value={roomName} maxLength={40} placeholder="New room without lights" onChange={(e) => setRoomName(e.target.value)} />
            <button disabled={!roomName.trim()}>Add</button>
          </form>
        </section>

        <section className="card">
          <h2>Limits</h2>
          <label className="row">
            Loudest volume
            <input type="number" min={10} max={100} value={settings.maxVolume} onChange={(e) => setSettings({ ...settings, maxVolume: Number(e.target.value) })} />
          </label>
          <button disabled={busy} onClick={() => run(async () => { await call('settings', settings); setMessage('Saved.'); })}>
            Save
          </button>
          {state.integrations.lights.mock && (
            <>
              <h2>Demo controls</h2>
              <button onClick={() => run(async () => { await call('mock/toggle-offline'); setMessage('Kitchen switched between online and offline.'); })}>
                Kitchen offline / online
              </button>
              <button onClick={() => run(async () => { await call('mock/fail-next'); setMessage('The next command will fail.'); })}>
                Make next command fail
              </button>
            </>
          )}
        </section>

        <section className="card">
          <h2>Weather</h2>
          <p>{state.weather && !state.weather.mock ? `Showing ${state.weather.place}.` : 'Showing demo weather.'}</p>
          <form
            className="row"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => setPlaces(await call('weather/search', { name: town })));
            }}
          >
            <input value={town} maxLength={60} placeholder="Your town" onChange={(e) => setTown(e.target.value)} />
            <button disabled={busy || town.trim().length < 2}>Search</button>
          </form>
          {places?.length === 0 && <p>No town found.</p>}
          {places?.map((place) => (
            <button
              key={`${place.latitude},${place.longitude}`}
              onClick={() =>
                run(async () => {
                  await call('weather/choose', place);
                  setPlaces(undefined);
                  setMessage(`Weather set to ${place.name}.`);
                })
              }
            >
              {place.name}, {place.region}
            </button>
          ))}
          <p className="note">Weather data by Open-Meteo.com (CC BY 4.0). Town search based on GeoNames.</p>
        </section>

        <section className="card">
          <h2>Waste collection</h2>
          <p>{state.waste && !state.waste.mock ? `Showing ${state.waste.address}.` : 'Almere: enter your address.'}</p>
          <form
            className="row"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => setHomes(await call('waste/find', { postcode, houseNumber: Number(houseNumber) })));
            }}
          >
            <input value={postcode} maxLength={7} placeholder="Postcode" onChange={(e) => setPostcode(e.target.value)} />
            <input value={houseNumber} maxLength={5} inputMode="numeric" placeholder="Number" onChange={(e) => setHouseNumber(e.target.value)} />
            <button disabled={busy || !postcode.trim() || !houseNumber.trim()}>Find</button>
          </form>
          {homes?.length === 0 && <p>No address found.</p>}
          {homes?.map((home) => (
            <button
              key={home.id}
              onClick={() =>
                run(async () => {
                  await call('waste/choose', home);
                  setHomes(undefined);
                  setPostcode('');
                  setHouseNumber('');
                  setMessage(`Waste calendar set to ${home.label}.`);
                })
              }
            >
              {home.label}
            </button>
          ))}
          {state.waste && !state.waste.mock && (
            <button onClick={() => run(async () => void (await call('waste/remove')))}>Remove address</button>
          )}
        </section>
      </div>
      {!hub.connected && <p>Offline</p>}
    </main>
  );
}
