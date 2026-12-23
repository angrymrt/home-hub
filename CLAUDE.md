# Home Hub

Self-hosted touch panel for lights and audio on a Surface Pro 7 (Windows 11 Home, Edge kiosk). Used by a family of 4: it must be obvious without explanation.

## Commands
- `npm run dev`: backend on :8788 (mocks; `-- --real` for real devices) and Vite on :5173
- `npm run demo`: built app with mocks on :8787
- `npm run check`: type checks and tests
- `npm run build` then `npm start`: production, real devices, on :8787

## Structure
- `shared/`: domain model and commands, including `applyCommand` (optimistic UI)
- `server/src/core/`: hub (the one command path), config, JSON files, logging
- `server/src/adapters/`: interfaces in `types.ts`, one folder per integration, `mock/`
- `web/src/`: React UI; `logic.ts` is DOM-free and tested
- `scripts/`: dev runner, panel install and start

## Conventions
- Waste: `adapters/waste/ximmio.ts` (Almere, unofficial API). Never show demo dates outside demo mode
- Weather: `adapters/weather/openMeteo.ts` (Open-Meteo, non-commercial, demo until a town is chosen in setup)
- Always dark (owner's choice, replaces the brief's evening-only dark mode). Lights use the vertical `Dimmer`
- TypeScript run directly by Node: `.ts` import extensions, erasable syntax only (no enums or parameter properties)
- The browser talks only to the backend. State goes out over SSE, commands come in as POSTs
- Limits are enforced in `core/hub.ts`, never only in the UI
- UI never sees Hue or Yamaha specifics; a Home Assistant adapter must be able to replace either. The "PHILIPS hue" and "YAMAHA MusicCast" text labels and colours are cosmetic only (owner's wish)
- Every adapter has a mock
- Secrets only in `data/secrets.json` (`core/secrets.ts`); register them with `registerSecret` so logs redact them
- Few dependencies, no database. UI text is English
- Check official API docs before writing an adapter
- Never send commands to real devices without asking the owner first

## Phases
1. Skeleton, mocks, touch UI (done)
2. Hue CLIP v2 (in use with the real bridge). Certificate pinned per connection; never disable TLS checks globally
3. Yamaha MusicCast (built, awaiting a test on real speakers)
4-6 (later, do not build yet): Spotify, Nest, AI assistant through a small tool allowlist
