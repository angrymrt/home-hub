import type { KeyboardEvent, PointerEvent } from 'react';
import type { LightGroup } from '../../../shared/model.ts';
import { t } from '../i18n.ts';
import { levelAt } from '../logic.ts';
import type { Hub } from '../useHub.ts';

/** Wall-dimmer control: a vertical bar that is tapped or dragged. Switching on and off is the Switch above it. */
export function Dimmer({ hub, light }: { hub: Hub; light: LightGroup }) {
  const on = light.online && light.on;
  const set = (brightness: number) => {
    // While dragging, only send when the level actually changes.
    if (brightness !== light.brightness || !light.on) {
      hub.send({ type: 'lights.set', lightGroupId: light.id, brightness });
    }
  };
  const fromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    set(levelAt(event.clientY, box.top, box.height));
  };
  const fromKey = (event: KeyboardEvent) => {
    const step = { ArrowUp: 5, ArrowDown: -5 }[event.key];
    if (step) set(Math.min(100, Math.max(1, light.brightness + step)));
  };

  return (
    <div className={on ? 'dimmer on' : 'dimmer'}>
      <div
        className="dimmer-track"
        role="slider"
        tabIndex={light.online ? 0 : -1}
        aria-label={t('Brightness {name}', { name: light.name })}
        aria-orientation="vertical"
        aria-valuemin={1}
        aria-valuemax={100}
        aria-valuenow={light.brightness}
        aria-disabled={!light.online}
        onPointerDown={(event) => {
          if (!light.online) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          fromPointer(event);
        }}
        onPointerMove={(event) => {
          if (light.online && event.currentTarget.hasPointerCapture(event.pointerId)) fromPointer(event);
        }}
        onKeyDown={fromKey}
      >
        <div className="dimmer-fill" style={{ height: `${light.online ? light.brightness : 0}%` }} />
        <span className="dimmer-level" title={light.offlineLamps ? t('{count} lamp(s) offline', { count: light.offlineLamps }) : undefined}>
          {light.online ? `${light.brightness}%` : t('Offline')}
          {light.online && light.offlineLamps ? ' ⚠' : ''}
        </span>
        <span className="hue-brand" aria-hidden="true">
          PHILIPS <strong>hue</strong>
        </span>
      </div>
    </div>
  );
}
