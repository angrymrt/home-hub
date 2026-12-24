import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import type { Room, TileSize } from '../../../shared/model.ts';
import { t } from '../i18n.ts';
import { moveTo, sizeFor } from '../logic.ts';
import { TrashIcon } from './icons.tsx';

export interface Layout {
  order: string[];
  sizes: Record<string, TileSize>;
  hidden: string[];
}

export const tileName = (room: Room) => (room.calendar ? t('Calendar') : room.sun ? t('Sun') : room.timer ? t('Timer') : room.name);

export const layoutOf = (rooms: Room[]): Layout => ({
  order: rooms.map((r) => r.id),
  sizes: Object.fromEntries(rooms.map((r) => [r.id, r.size])),
  hidden: rooms.filter((r) => r.hidden).map((r) => r.id),
});

/** The rooms as they would look with a layout that is not saved yet. */
export function arranged(rooms: Room[], layout: Layout): Room[] {
  const position = (id: string) => (layout.order.indexOf(id) + 1 || Infinity);
  return [...rooms]
    .sort((a, b) => position(a.id) - position(b.id) || 0)
    .map((r) => ({ ...r, size: layout.sizes[r.id] ?? r.size, hidden: layout.hidden.includes(r.id) }));
}

type Gesture =
  | { kind: 'move'; id: string; x: number; y: number; width: number; height: number; grabX: number; grabY: number }
  | { kind: 'resize'; id: string; left: number; top: number; column: number; row: number };

const GAP = 14; // as in the stylesheet
const SETTLE_MS = 220;

/**
 * The grid of tiles. While editing, a tile follows the finger and the others make way, and the
 * corner handle makes it larger or smaller. The page order never changes, only the CSS `order`,
 * so a dragged tile keeps hold of the pointer.
 */
export function TileGrid<T extends { room: Room }>({ tiles, layout, onChange, children }: {
  tiles: T[];
  layout: Layout | undefined; // set while editing
  onChange: (next: Layout) => void;
  children: (tile: T) => ReactNode;
}) {
  const grid = useRef<HTMLElement>(null);
  const [gesture, setGesture] = useState<Gesture>();
  const over = useRef<string>(undefined);
  const settledAt = useRef(0);
  const places = useRef(new Map<string, DOMRect>());

  useEffect(() => {
    if (!layout) setGesture(undefined);
  }, [layout]);

  // Tiles that changed place slide there instead of jumping.
  useLayoutEffect(() => {
    for (const cell of grid.current?.querySelectorAll<HTMLElement>('[data-tile]') ?? []) {
      const id = cell.dataset.tile!;
      // offset* is the place in the grid, without any animation that is still running.
      const now = new DOMRect(cell.offsetLeft, cell.offsetTop, cell.offsetWidth, cell.offsetHeight);
      const before = places.current.get(id);
      places.current.set(id, now);
      if (!layout || !before || (gesture?.kind === 'move' && gesture.id === id)) continue;
      const dx = before.x - now.x;
      const dy = before.y - now.y;
      if (dx || dy) cell.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: SETTLE_MS, easing: 'ease-out' });
    }
  });

  const start = (event: PointerEvent<HTMLElement>, room: Room, kind: Gesture['kind']) => {
    const rect = event.currentTarget.closest('[data-tile]')!.getBoundingClientRect();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.stopPropagation();
    over.current = undefined;
    setGesture(
      kind === 'move'
        ? { kind, id: room.id, x: rect.left, y: rect.top, width: rect.width, height: rect.height, grabX: event.clientX - rect.left, grabY: event.clientY - rect.top }
        // Measured once: resizing can move the tile and lower every row, which must not feed back.
        : { kind, id: room.id, left: rect.left, top: rect.top, column: (rect.width + GAP) / room.size.w, row: (rect.height + GAP) / room.size.h },
    );
  };

  const move = (event: PointerEvent<HTMLElement>) => {
    if (!gesture || !layout || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    if (gesture.kind === 'resize') {
      const size = sizeFor((event.clientX - gesture.left + GAP) / gesture.column, (event.clientY - gesture.top + GAP) / gesture.row);
      const current = layout.sizes[gesture.id];
      if (size.w !== current?.w || size.h !== current.h) onChange({ ...layout, sizes: { ...layout.sizes, [gesture.id]: size } });
      return;
    }
    setGesture({ ...gesture, x: event.clientX - gesture.grabX, y: event.clientY - gesture.grabY });
    if (Date.now() < settledAt.current) return;
    const target = document
      .elementsFromPoint(event.clientX, event.clientY)
      .map((e) => (e.closest('[data-tile]') as HTMLElement | null)?.dataset.tile)
      .find((id) => id !== undefined && id !== gesture.id);
    // Move only on entering another tile; otherwise two tiles of different sizes keep swapping.
    if (target === over.current) return;
    over.current = target;
    if (!target) return;
    settledAt.current = Date.now() + SETTLE_MS;
    onChange({ ...layout, order: moveTo(layout.order, gesture.id, target) });
  };

  const handlers = (room: Room, kind: Gesture['kind']) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (kind === 'move' && (event.target as Element).closest('button')) return;
      start(event, room, kind);
    },
    onPointerMove: move,
    onPointerUp: () => setGesture(undefined),
    onPointerCancel: () => setGesture(undefined),
  });

  const position = new Map(tiles.map((tile, index) => [tile.room.id, index]));
  return (
    <section className="tiles" ref={grid}>
      {[...tiles]
        .sort((a, b) => a.room.id.localeCompare(b.room.id))
        .map((tile) => {
          const { room } = tile;
          const dragged = gesture?.kind === 'move' && gesture.id === room.id ? gesture : undefined;
          const style: Record<string, string | number> = {
            order: position.get(room.id)!,
            gridColumn: `span ${room.size.w}`,
            gridRow: `span ${room.size.h}`,
          };
          if (dragged) Object.assign(style, { '--x': `${dragged.x}px`, '--y': `${dragged.y}px`, '--w': `${dragged.width}px`, '--h': `${dragged.height}px` });
          return (
            <div key={room.id} className={dragged ? 'cell dragging' : 'cell'} style={style as CSSProperties} data-tile={room.id}>
              {children(tile)}
              {layout && (
                <div className="edit-cover" {...handlers(room, 'move')}>
                  <b>{tileName(room)}</b>
                  <button
                    className="remove"
                    aria-label={t('Remove {name}', { name: tileName(room) })}
                    onClick={() => onChange({ ...layout, hidden: [...layout.hidden, room.id] })}
                  >
                    <TrashIcon />
                  </button>
                  <span className="resize" role="button" aria-label={t('Resize {name}', { name: tileName(room) })} {...handlers(room, 'resize')}>
                    <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.500" strokeLinecap="round" aria-hidden="true">
                      <path d="M20 8L8 20M20 15l-5 5" />
                    </svg>
                  </span>
                </div>
              )}
            </div>
          );
        })}
    </section>
  );
}

/** Tiles that were removed, to put back. */
export function AddTiles({ rooms, layout, onChange, onClose }: { rooms: Room[]; layout: Layout; onChange: (next: Layout) => void; onClose: () => void }) {
  const gone = rooms.filter((r) => r.hidden);
  return (
    <div className="overlay" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="details add-tiles" role="dialog" aria-label={t('Add tile')}>
        <h2>{t('Add tile')}</h2>
        {gone.length === 0 && <p>{t('Nothing to add.')}</p>}
        <div className="choices">
          {gone.map((room) => {
            const parent = rooms.find((r) => r.id === room.parentId);
            return (
              <button
                key={room.id}
                // It comes back at the end, where it is easy to find.
                onClick={() =>
                  onChange({
                    ...layout,
                    hidden: layout.hidden.filter((id) => id !== room.id),
                    order: [...layout.order.filter((id) => id !== room.id), room.id],
                  })
                }
              >
                + {tileName(room)}
                {parent && <small>{t('button in {name}', { name: parent.name })}</small>}
              </button>
            );
          })}
        </div>
        <button onClick={onClose}>{t('Close')}</button>
      </div>
    </div>
  );
}
