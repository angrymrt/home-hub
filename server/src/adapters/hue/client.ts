// HTTPS to the Hue Bridge. The bridge's certificate is not from a public authority and
// names the bridge id instead of its IP address, so the usual checks cannot work.
// Instead the exact certificate seen at pairing is pinned, for these connections only.
import { Agent, request, type RequestOptions } from 'node:https';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { connect, type TLSSocket } from 'node:tls';

export class CertificateMismatch extends Error {
  constructor() {
    super('The Hue Bridge certificate changed. Pair again in setup.');
  }
}

export interface BridgeCertificate {
  fingerprint: string;
  commonName: string;
  /** Whether it chains to the given authority; undefined when none was given. */
  trusted?: boolean;
}

export function readCertificate(host: string, port: number, ca?: string): Promise<BridgeCertificate> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port, ca, rejectUnauthorized: false, checkServerIdentity: () => undefined });
    socket.setTimeout(4000, () => socket.destroy(new Error('No answer from that address')));
    socket.once('error', reject);
    socket.once('secureConnect', () => {
      const cert = socket.getPeerCertificate();
      resolve({
        fingerprint: cert.fingerprint256,
        commonName: String(cert.subject?.CN ?? '').toLowerCase(),
        trusted: ca ? socket.authorized : undefined,
      });
      socket.end();
    });
  });
}

/** Hands a connection to the request only after its certificate matched, so nothing is sent to an impostor. */
class PinnedAgent extends Agent {
  #fingerprint: string;

  constructor(fingerprint: string) {
    super({ keepAlive: true });
    this.#fingerprint = fingerprint;
  }

  override createConnection(options: RequestOptions, callback?: (error: Error | null, socket: Duplex) => void): undefined {
    const socket: TLSSocket = connect({
      host: options.host!,
      port: Number(options.port),
      rejectUnauthorized: false, // replaced by the fingerprint check below
    });
    const fail = (error: Error) => callback!(error, undefined as unknown as Duplex);
    socket.once('error', fail);
    socket.setTimeout(4000, () => socket.destroy(new Error('The Hue Bridge did not answer')));
    socket.once('secureConnect', () => {
      socket.off('error', fail);
      socket.setTimeout(0);
      if (socket.getPeerCertificate().fingerprint256 !== this.#fingerprint) {
        socket.destroy();
        return fail(new CertificateMismatch());
      }
      callback!(null, socket);
    });
  }
}

export interface Reply {
  status: number;
  body: any;
}

export class BridgeClient {
  host: string;
  port: number;
  appKey: string | undefined;
  #agent: PinnedAgent;

  constructor(host: string, port: number, fingerprint: string, appKey?: string) {
    this.host = host;
    this.port = port;
    this.appKey = appKey;
    this.#agent = new PinnedAgent(fingerprint);
  }

  close(): void {
    this.#agent.destroy();
  }

  #open(method: string, path: string, headers: Record<string, string>, signal?: AbortSignal) {
    if (this.appKey) headers['hue-application-key'] = this.appKey;
    return request({ agent: this.#agent, host: this.host, port: this.port, method, path, headers, signal });
  }

  send(method: 'GET' | 'PUT' | 'POST', path: string, body?: unknown): Promise<Reply> {
    return new Promise((resolve, reject) => {
      const req = this.#open(method, path, { 'content-type': 'application/json' }, AbortSignal.timeout(4000));
      req.once('error', reject);
      req.once('response', async (res) => {
        try {
          let text = '';
          for await (const chunk of res) text += chunk;
          resolve({ status: res.statusCode!, body: text ? JSON.parse(text) : undefined });
        } catch {
          reject(new Error('Unreadable answer from the Hue Bridge'));
        }
      });
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  }

  /** The bridge's live event stream; resolves once the bridge starts answering. */
  stream(path: string, signal: AbortSignal): Promise<IncomingMessage> {
    return new Promise((resolve, reject) => {
      const req = this.#open('GET', path, { accept: 'text/event-stream' }, signal);
      req.once('error', reject);
      req.once('response', (res) => {
        if (res.statusCode === 200) resolve(res);
        else {
          res.resume();
          reject(new Error(`The Hue Bridge refused the event stream (${res.statusCode})`));
        }
      });
      req.end();
    });
  }
}
