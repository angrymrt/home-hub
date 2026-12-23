import { useCallback, useEffect, useRef, useState } from 'react';
import type { Command, CommandResult } from '../../shared/commands.ts';
import type { HubState } from '../../shared/model.ts';
import { CommandQueue, targetsOf, viewOf } from './logic.ts';

export async function post<T>(path: string, body: unknown, timeoutMs = 8000): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? 'Request failed');
  return data as T;
}

export interface Hub {
  state: HubState | undefined;
  connected: boolean;
  error: string | undefined;
  failed: Set<string>;
  send: (command: Command) => void;
}

export function useHub(): Hub {
  const [server, setServer] = useState<HubState>();
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string>();
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [, setVersion] = useState(0);
  const errorTimer = useRef<number>(undefined);

  const [queue] = useState(
    () =>
      new CommandQueue(
        (command) => post<CommandResult>('/api/command', command),
        () => setVersion((v) => v + 1),
        (command, result) => {
          if ('state' in result) {
            setServer((old) => (!old || result.state.rev >= old.rev ? result.state : old));
          }
          if (!result.ok) {
            setError(result.error);
            setFailed(new Set(targetsOf(command)));
            window.clearTimeout(errorTimer.current);
            errorTimer.current = window.setTimeout(() => {
              setError(undefined);
              setFailed(new Set());
            }, 5000);
          }
        },
      ),
  );

  useEffect(() => {
    const events = new EventSource('/api/events');
    events.onopen = () => setConnected(true);
    events.onerror = () => {
      setConnected(false);
      // EventSource gives up after some errors, such as a 502 while the backend restarts.
      if (events.readyState === EventSource.CLOSED) window.setTimeout(() => location.reload(), 3000);
    };
    events.onmessage = (event) => setServer(JSON.parse(event.data) as HubState);
    return () => events.close();
  }, []);

  const send = useCallback((command: Command) => queue.send(command), [queue]);
  return { state: server && viewOf(server, queue.pending()), connected, error, failed, send };
}
