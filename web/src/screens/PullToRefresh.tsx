import { useEffect, useState } from 'react';
import { pullProgress } from '../logic.ts';

/** Drag down from the top edge to load the panel afresh, with the round arrow known from Android. */
export function PullToRefresh() {
  const [progress, setProgress] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let start: { x: number; y: number } | undefined;
    let pulled = 0;
    let busy = false;
    const show = (value: number) => setProgress((pulled = value));
    const down = (e: TouchEvent) => {
      // A list that is scrolled down has to be able to scroll back up.
      let scrolled = false;
      for (let el = e.target as Element | null; el; el = el.parentElement) scrolled ||= el.scrollTop > 0;
      const touch = e.touches[0]!;
      start = !busy && e.touches.length === 1 && !scrolled ? { x: touch.clientX, y: touch.clientY } : undefined;
      if (!busy) show(0);
    };
    const move = (e: TouchEvent) => {
      if (start) show(pullProgress(start, { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY }));
    };
    const rest = () => {
      busy = false;
      setLoading(false);
      show(0);
    };
    const up = (e: TouchEvent) => {
      start = undefined;
      if (busy) return;
      if (e.type !== 'touchend' || pulled < 1) return show(0);
      busy = true;
      setLoading(true);
      // Long enough to see it turn. Only reload when the service answers, or the panel
      // would be left on the browser's error page.
      window.setTimeout(() => {
        fetch('/api/health').then((r) => (r.ok ? window.location.reload() : rest())).catch(rest);
      }, 600);
    };
    const events = { touchstart: down, touchmove: move, touchend: up, touchcancel: up };
    for (const [name, handler] of Object.entries(events)) window.addEventListener(name, handler as EventListener, { passive: true });
    return () => {
      for (const [name, handler] of Object.entries(events)) window.removeEventListener(name, handler as EventListener);
    };
  }, []);

  if (!loading && progress < 0.1) return null;
  // It follows the finger, a little further than the point where letting go refreshes.
  const drawn = loading ? 1 : Math.min(progress, 1.4);
  return (
    <div className={loading ? 'pull loading-now' : 'pull'} style={{ translate: `-50% ${drawn * 90 - 60}px`, opacity: Math.min(drawn, 1) }} aria-hidden="true">
      <svg viewBox="0 0 24 24" style={loading ? undefined : { rotate: `${progress * 270}deg` }}>
        <path d="M19 12a7 7 0 1 1-2.05-4.95" />
        <path className="head" d="M20 3.5v6h-6z" />
      </svg>
    </div>
  );
}
