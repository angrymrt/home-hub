import { useState, type FormEvent } from 'react';
import type { FoundDevice, HubState, WasteMatch } from '../../../shared/model.ts';
import { t } from '../i18n.ts';
import { PencilIcon, TrashIcon } from './icons.tsx';
import { dashboardOf, moveTile } from '../logic.ts';
import { post, type Hub } from '../useHub.ts';

const colours = ['#4f8cff', '#ff7aa2', '#3ecf8e', '#f5b13d', '#a57cf0', '#ff6b4a'];

export function Setup({ hub, state, onBack }: { hub: Hub; state: HubState; onBack: () => void }) {
  const [bridges, setBridges] = useState<FoundDevice[]>();
  const [speakers, setSpeakers] = useState<FoundDevice[]>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [town, setTown] = useState('');
  const [feed, setFeed] = useState({ name: '', url: '', colour: colours[0]! });
  const [feedError, setFeedError] = useState('');
  const [showAddress, setShowAddress] = useState(false);
  const [editing, setEditing] = useState<string>(); // calendar id
  const [removing, setRemoving] = useState<string>();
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
  const closeForm = () => {
    setEditing(undefined);
    setFeed({ name: '', url: '', colour: colours[0]! });
    setFeedError('');
    setShowAddress(false);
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
  const tiles = dashboardOf(state.rooms).map((tile) => tile.room);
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
        <button onClick={onBack}>‹ {t('Back')}</button>
        <h1>{t('Setup')}</h1>
      </header>
      <p role="status">{busy ? t('Working…') : t(message)}</p>
      <div className="columns">
        <section className="card">
          <h2>Hue Bridge {state.integrations.lights.mock && <em>{t('Demo')}</em>}</h2>
          <p>{state.integrations.lights.online ? t('Connected.') : state.integrations.lights.detail ? t(state.integrations.lights.detail) : t('Connecting…')}</p>
          <button disabled={busy} onClick={() => run(async () => setBridges(await call('lights/discover')))}>
            {t('Search for bridge')}
          </button>
          {bridges?.length === 0 && <p>{t('No bridge found. Type its address below.')}</p>}
          <form
            className="row"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => setBridges([await call<FoundDevice>('lights/probe', { address: address.trim() })]));
            }}
          >
            <input value={address} maxLength={15} inputMode="decimal" placeholder={t('Bridge IP address')} onChange={(e) => setAddress(e.target.value)} />
            <button disabled={busy || !address.trim()}>{t('Check')}</button>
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
                {t('Pair')}
              </button>
            </div>
          ))}
          <h2>{t('Yamaha speakers')} {state.integrations.audio.mock && <em>{t('Demo')}</em>}</h2>
          {!state.integrations.audio.online && <p>{t(state.integrations.audio.detail ?? '')}</p>}
          <button disabled={busy} onClick={() => run(async () => setSpeakers(await call('audio/discover')))}>
            {t('Search for speakers')}
          </button>
          {speakers?.length === 0 && <p>{t('No speakers found. Type an address below.')}</p>}
          {speakers?.map((found) => (
            <div className="row" key={found.id}>
              <span className="name">{found.name} ({found.address})</span>
              {!state.integrations.audio.mock &&
                (found.added || Object.keys(state.speakers).some((id) => id.startsWith(`${found.id}:`)) ? (
                  <span>{t('Added')}</span>
                ) : (
                  <button disabled={busy} onClick={() => run(async () => void (await call('audio/add', { deviceId: found.id })))}>
                    {t('Add')}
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
            <input value={speakerAddress} maxLength={15} inputMode="decimal" placeholder={t('Speaker IP address')} onChange={(e) => setSpeakerAddress(e.target.value)} />
            <button disabled={busy || !speakerAddress.trim()}>{t('Check')}</button>
          </form>
          {!state.integrations.audio.mock &&
            Object.values(state.speakers)
              .filter((speaker) => speaker.id.endsWith(':main'))
              .map((speaker) => (
                <div className="row" key={speaker.id}>
                  <span className="name">{speaker.name}{!speaker.online && ` (${t('offline')})`}</span>
                  <button disabled={busy} onClick={() => run(async () => void (await call('audio/remove', { deviceId: speaker.id.split(':')[0] })))}>
                    {t('Remove')}
                  </button>
                </div>
              ))}
        </section>

        <section className="card rooms">
          <h2>{t('Rooms')}</h2>
          {listed.length > 0 && (
            <p className="note">{t('Arrows change the order on the dashboard; Large or Small sets the tile size. "All off" still includes hidden rooms.')}</p>
          )}
          {listed.map((room) => {
            const kind = room.small ? small : large;
            const place = kind.indexOf(room.id);
            return (
              <div className="room-row" key={room.id}>
                <span className="name">{room.calendar ? t('Calendar') : room.sun ? t('Sun') : room.name}{room.zone && ` (${t('zone')})`}</span>
                {place >= 0 && (
                  <>
                    <button disabled={busy || place === 0} onClick={() => move(room.id, kind, -1)} aria-label={t('Move {name} up', { name: room.name })}>▲</button>
                    <button disabled={busy || place === kind.length - 1} onClick={() => move(room.id, kind, 1)} aria-label={t('Move {name} down', { name: room.name })}>▼</button>
                    <button
                      onClick={() => run(async () => void (await call('rooms/size', { roomId: room.id, small: !room.small })))}
                    >
                      {room.small ? t('Small') : t('Large')}
                    </button>
                  </>
                )}
                <button
                  className={room.hidden ? 'visibility' : 'visibility on'}
                  aria-pressed={!room.hidden}
                  onClick={() => run(async () => void (await call('rooms/visibility', { roomId: room.id, hidden: !room.hidden })))}
                >
                  {room.hidden ? t('Hidden') : t('Shown')}
                </button>
              </div>
            );
          })}
          {Object.values(state.speakers).map((speaker) => (
            <label className="row" key={speaker.id}>
              {t('{name} speaker is in', { name: speaker.name })}
              <select
                value={state.rooms.find((r) => r.speakerIds.includes(speaker.id) && !r.id.startsWith('room-'))?.id ?? 'own'}
                onChange={(e) =>
                  run(async () => void (await call('speakers/assign', { speakerId: speaker.id, roomId: e.target.value })))
                }
              >
                <option value="own">{t('Own tile')}</option>
                {state.rooms.filter((r) => !r.calendar && !r.sun && !r.id.startsWith('room-')).map((room) => (
                  <option key={room.id} value={room.id}>{room.name}</option>
                ))}
              </select>
            </label>
          ))}
          {state.rooms.filter((r) => r.id.startsWith('extra-') && !hueRooms.has(r.id)).map((room) => (
            <div className="row" key={room.id}>
              <span>{room.name}</span>
              <button onClick={() => run(async () => void (await call('rooms/remove', { roomId: room.id })))}>{t('Remove')}</button>
            </div>
          ))}
          <form className="row" onSubmit={addRoom}>
            <input value={roomName} maxLength={40} placeholder={t('New room without lights')} onChange={(e) => setRoomName(e.target.value)} />
            <button disabled={!roomName.trim()}>{t('Add')}</button>
          </form>
        </section>

        <section className="card">
          <h2>{t('Language')}</h2>
          <div className="choices">
            {(['en', 'nl'] as const).map((language) => (
              <button
                key={language}
                className={state.settings.language === language ? 'on' : ''}
                aria-pressed={state.settings.language === language}
                onClick={() => run(async () => void (await call('language', { language })))}
              >
                {language === 'en' ? 'English' : 'Nederlands'}
              </button>
            ))}
          </div>
          <h2>{t('Limits')}</h2>
          <label className="row">
            {t('Loudest volume')}
            <input type="number" min={10} max={100} value={settings.maxVolume} onChange={(e) => setSettings({ ...settings, maxVolume: Number(e.target.value) })} />
          </label>
          <button disabled={busy} onClick={() => run(async () => { await call('settings', settings); setMessage(t('Saved.')); })}>
            {t('Save')}
          </button>
          {state.integrations.lights.mock && (
            <>
              <h2>{t('Demo controls')}</h2>
              <button onClick={() => run(async () => { await call('mock/toggle-offline'); setMessage(t('Kitchen switched between online and offline.')); })}>
                {t('Kitchen offline / online')}
              </button>
              <button onClick={() => run(async () => { await call('mock/fail-next'); setMessage(t('The next command will fail.')); })}>
                {t('Make next command fail')}
              </button>
            </>
          )}
        </section>

        <section className="card">
          <h2>{t('Calendar')} {state.calendar?.mock && <em>{t('Demo')}</em>}</h2>
          {!state.calendar?.mock &&
            state.calendar?.sources.map((source) => (
              <div className="row" key={source.id}>
                <span className="dot" style={{ background: source.colour }} />
                <span className="name">{source.name}{!source.online && ` (${t('offline')})`}</span>
                <button
                  className="icon"
                  disabled={busy}
                  aria-label={t('Edit {name}', { name: source.name })}
                  onClick={() => {
                    closeForm();
                    setRemoving(undefined);
                    setEditing(source.id);
                    setFeed({ name: source.name, url: '', colour: source.colour });
                  }}
                >
                  <PencilIcon />
                </button>
                {/* Removing takes a second tap: the address would have to be copied from Google again. */}
                <button
                  className={removing === source.id ? 'icon confirm' : 'icon'}
                  disabled={busy}
                  aria-label={t('Remove {name}', { name: source.name })}
                  onClick={() => {
                    if (removing !== source.id) return setRemoving(source.id);
                    setRemoving(undefined);
                    if (editing === source.id) closeForm();
                    void run(async () => void (await call('calendar/remove', { calendarId: source.id })));
                  }}
                >
                  <TrashIcon />
                  {removing === source.id && <span>{t('Sure?')}</span>}
                </button>
              </div>
            ))}
          <p className="note">{t('In Google Calendar on a computer: Settings, pick the calendar, "Integrate calendar", copy the "Secret address in iCal format". Keep that address private.')}</p>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              setFeedError('');
              void run(async () => {
                try {
                  if (editing) await call('calendar/update', { calendarId: editing, ...feed });
                  else await call('calendar/add', feed);
                } catch (error) {
                  // Shown by the form: the message at the top of the page may be out of view.
                  setFeedError((error as Error).message);
                  return;
                }
                const colour = colours[(colours.indexOf(feed.colour) + 1) % colours.length]!;
                setMessage(editing ? t('Saved.') : t('Calendar added.'));
                closeForm();
                setFeed({ name: '', url: '', colour });
              });
            }}
          >
            <input value={feed.name} maxLength={30} placeholder={t('Name, for example Family')} onChange={(e) => setFeed({ ...feed, name: e.target.value })} />
            <div className="row">
              <input
                type={showAddress ? 'text' : 'password'}
                autoComplete="off"
                value={feed.url}
                maxLength={600}
                placeholder={editing ? t('New address (leave empty to keep)') : t('Secret iCal address')}
                aria-invalid={!!feedError}
                onChange={(e) => {
                  setFeed({ ...feed, url: e.target.value });
                  setFeedError('');
                }}
              />
              <button type="button" onClick={() => setShowAddress(!showAddress)}>
                {showAddress ? t('Hide') : t('Show')}
              </button>
            </div>
            <div className="choices">
              {colours.map((colour) => (
                <button
                  type="button"
                  key={colour}
                  className={colour === feed.colour ? 'swatch chosen' : 'swatch'}
                  style={{ background: colour }}
                  aria-label={t('Colour {number}', { number: colours.indexOf(colour) + 1 })}
                  aria-pressed={colour === feed.colour}
                  onClick={() => setFeed({ ...feed, colour })}
                />
              ))}
            </div>
            <button disabled={busy || !feed.name.trim() || (!editing && !feed.url.trim())}>
              {busy ? t('Working…') : editing ? t('Save') : t('Add')}
            </button>
            {editing && (
              <button type="button" onClick={closeForm}>
                {t('Cancel')}
              </button>
            )}
            {feedError && <p className="error" role="alert">{t(feedError)}</p>}
          </form>
          <label className="row">
            {t('Events on the tile')}
            <input
              type="number"
              min={1}
              max={15}
              value={state.settings.calendarEvents}
              onChange={(e) => {
                const count = Number(e.target.value);
                if (count >= 1 && count <= 15) void run(async () => void (await call('calendar/count', { count })));
              }}
            />
          </label>
        </section>

        <section className="card">
          <h2>{t('Weather')}</h2>
          <p>{state.weather && !state.weather.mock ? t('Showing {name}.', { name: state.weather.place }) : t('Showing demo weather.')}</p>
          <form
            className="row"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => setPlaces(await call('weather/search', { name: town })));
            }}
          >
            <input value={town} maxLength={60} placeholder={t('Your town')} onChange={(e) => setTown(e.target.value)} />
            <button disabled={busy || town.trim().length < 2}>{t('Search')}</button>
          </form>
          {places?.length === 0 && <p>{t('No town found.')}</p>}
          {places?.map((place) => (
            <button
              key={`${place.latitude},${place.longitude}`}
              onClick={() =>
                run(async () => {
                  await call('weather/choose', place);
                  setPlaces(undefined);
                  setMessage(t('Weather set to {name}.', { name: place.name }));
                })
              }
            >
              {place.name}, {place.region}
            </button>
          ))}
          <p className="note">{t('Weather data by Open-Meteo.com (CC BY 4.0). Town search based on GeoNames.')}</p>
        </section>

        <section className="card">
          <h2>{t('Waste collection')}</h2>
          <p>{state.waste && !state.waste.mock ? t('Showing {name}.', { name: state.waste.address }) : t('Almere: enter your address.')}</p>
          <form
            className="row"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => setHomes(await call('waste/find', { postcode, houseNumber: Number(houseNumber) })));
            }}
          >
            <input value={postcode} maxLength={7} placeholder={t('Postcode')} onChange={(e) => setPostcode(e.target.value)} />
            <input value={houseNumber} maxLength={5} inputMode="numeric" placeholder={t('Number')} onChange={(e) => setHouseNumber(e.target.value)} />
            <button disabled={busy || !postcode.trim() || !houseNumber.trim()}>{t('Find')}</button>
          </form>
          {homes?.length === 0 && <p>{t('No address found.')}</p>}
          {homes?.map((home) => (
            <button
              key={home.id}
              onClick={() =>
                run(async () => {
                  await call('waste/choose', home);
                  setHomes(undefined);
                  setPostcode('');
                  setHouseNumber('');
                  setMessage(t('Waste calendar set to {name}.', { name: home.label }));
                })
              }
            >
              {home.label}
            </button>
          ))}
          {state.waste && !state.waste.mock && (
            <button onClick={() => run(async () => void (await call('waste/remove')))}>{t('Remove address')}</button>
          )}
          <p>{t('Show collection days in')}</p>
          <div className="choices">
            {([['bar', t('Top bar')], ['calendar', t('Calendar')], ['both', t('Both')]] as const).map(([wasteIn, label]) => (
              <button
                key={wasteIn}
                className={state.settings.wasteIn === wasteIn ? 'on' : ''}
                aria-pressed={state.settings.wasteIn === wasteIn}
                onClick={() => run(async () => void (await call('waste/show', { wasteIn })))}
              >
                {label}
              </button>
            ))}
          </div>
        </section>
      </div>
      {!hub.connected && <p>{t('Offline')}</p>}
    </main>
  );
}
