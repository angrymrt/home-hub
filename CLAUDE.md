# Home Hub

Self-hosted touch panel for the home on a Surface Pro 7 (Windows 11 Home, Edge kiosk): lights, speakers, weather, calendar and waste collection. Used by a family of 4: it must be obvious without explanation.

## Commands
- `npm run dev`: backend on :8788 (mocks; `-- --real` for real devices) and Vite on :5173
- `npm run demo`: built app with mocks on :8787
- `npm run check`: type checks and tests
- `npm run build` then `npm start`: production, real devices, on :8787

A change in `web/` needs `npm run build` and a page refresh; a change in `server/` or `shared/` also needs a server restart.

## Structure
- `shared/`: domain model and commands, including `applyCommand` (optimistic UI)
- `server/src/core/`: hub (the one command path), config, secrets, JSON files, logging
- `server/src/adapters/`: interfaces in `types.ts`; `hue/`, `yamaha/`, `weather/` (Open-Meteo, KNMI radar), `calendar/` (iCal), `waste/` (Ximmio), `mock/`
- `server/src/setup.ts`: the POST routes behind setup and the dashboard editor
- `web/src/`: React UI; `logic.ts` and `astro.ts` (sun and moon) are DOM-free and tested; `i18n.ts`
- `web/src/screens/`: `Home` (dashboard), `EditTiles` (arranging), one file per screen
- `scripts/`: dev runner, panel install and start

## Conventions
- TypeScript run directly by Node: `.ts` import extensions, erasable syntax only (no enums or parameter properties)
- The browser talks only to the backend, also for map tiles, radar and cover art. State goes out over SSE, commands come in as POSTs
- Keep the SSE state small; fetch long details (event descriptions, radar) on demand
- Limits are enforced in `core/hub.ts`, never only in the UI
- UI never sees Hue or Yamaha specifics; a Home Assistant adapter must be able to replace either. The "PHILIPS hue" and "YAMAHA MusicCast" text labels and colours are cosmetic only (owner's wish)
- Every device adapter has a mock
- Secrets (Hue key, private calendar addresses) only in `data/secrets.json` (`core/secrets.ts`); register them with `registerSecret` so logs redact them
- Few dependencies (`multicast-dns`, `ical.js`), no database
- Check official API docs before writing an adapter. Ximmio has no documented API
- Never send commands to real devices without asking the owner first
- The GitHub repo is public: no addresses, town, room names or appointments in code, tests or commits

## UI
- On-screen text is English in the code and goes through `t()`; add the Dutch to `i18n.ts` (a test checks this)
- Always dark (owner's choice, replaces the brief's evening-only dark mode). Lights use the vertical `Dimmer`
- Dashboard tiles sit on a grid of 4 columns and 6 rows, 1-4 wide and 1-6 high; one row high shows the essentials only. Calendar and sun are tiles too (virtual rooms built in `core/hub.ts`)
- Order, size and visibility of tiles are edited on the dashboard (hold the pencil), not in setup. Setup has a side menu per subject
- The home screen never scrolls
- Never show demo data for waste or calendar outside demo mode

## Status
1. Skeleton, mocks, touch UI: done
2. Philips Hue (CLIP v2): in use with the real bridge. Certificate pinned per connection; never disable TLS checks globally
3. Yamaha MusicCast: in use; the owner confirmed it works on the real speaker
4-6 (later, do not build unasked): Spotify, Nest, AI assistant through a small tool allowlist

Added on request beyond the plan: weather and forecast with rain radar, waste collection, calendars, sun and moon, Dutch, the tile editor, a night mode (00:00-07:00 the idle screen is black and the backlight at its lowest, via `adapters/screen/`), a kitchen timer tile with an alarm (kept in memory by the hub).

The panel runs from its own `panel` account, installed with `scripts/install-panel.ps1`. Not yet tested: start after a reboot, night dimming from that account.
