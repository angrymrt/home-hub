// Yamaha Extended Control: plain HTTP on the local network, JSON answers with a response_code.
export class YamahaClient {
  address: string;
  port: number;
  #eventPort: () => number | undefined;

  constructor(address: string, port: number, eventPort: () => number | undefined = () => undefined) {
    this.address = address;
    this.port = port;
    this.#eventPort = eventPort;
  }

  get(path: string): Promise<any> {
    return this.#call(path);
  }

  post(path: string, body: unknown): Promise<any> {
    return this.#call(path, body);
  }

  async #call(path: string, body?: unknown): Promise<any> {
    const headers: Record<string, string> = {};
    const eventPort = this.#eventPort();
    // These two headers subscribe to UDP events for 10 minutes; every request renews them.
    if (eventPort) Object.assign(headers, { 'X-AppName': 'MusicCast/1.0', 'X-AppPort': String(eventPort) });
    const response = await fetch(`http://${this.address}:${this.port}/YamahaExtendedControl/v1/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
    });
    const answer = (await response.json()) as { response_code?: number };
    if (!response.ok || answer.response_code !== 0) {
      throw new Refused(`The speaker refused that (code ${answer.response_code ?? response.status})`);
    }
    return answer;
  }
}

/** The device answered, so it is online, but it said no. */
export class Refused extends Error {}
