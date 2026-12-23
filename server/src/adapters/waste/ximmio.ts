// Waste collection dates for Gemeente Almere, from its calendar supplier Ximmio.
// Not a documented public API; request format as used by the Home Assistant add-on
// https://github.com/mampfes/hacs_waste_collection_schedule (source ximmio_nl).
import type { Waste, WasteAddress, WasteMatch } from '../../../../shared/model.ts';
import { log } from '../../core/log.ts';

const API = 'https://wasteapi.ximmio.com/api';
const ALMERE = '53d8db94-7945-42fd-9742-9bbc71dbe4c1';
const REFRESH_MS = 12 * 60 * 60_000;
const RETRY_MS = 15 * 60_000;

/** Local calendar date, "YYYY-MM-DD". */
export const dayOf = (time: number) => new Date(time).toLocaleDateString('sv-SE');

function demo(): Waste {
  const inDays = (n: number) => dayOf(Date.now() + n * 86_400_000);
  return {
    address: 'Demo street 1',
    pickups: [
      { date: inDays(1), types: ['PAPER'] },
      { date: inDays(8), types: ['GREEN'] },
      { date: inDays(15), types: ['BULKYRESTWASTE'] },
    ],
    online: true,
    mock: true,
  };
}

export class WasteService {
  /** Shows made-up dates when no address is chosen; only for demo mode. */
  demo = false;
  #address: () => WasteAddress | undefined;
  #fetch: typeof fetch;
  #listeners: (() => void)[] = [];
  #current: Waste | undefined;
  #timer: NodeJS.Timeout | undefined;
  #request = 0;

  constructor(address: () => WasteAddress | undefined, fetchImpl: typeof fetch = fetch) {
    this.#address = address;
    this.#fetch = fetchImpl;
  }

  onChange(listener: () => void): void {
    this.#listeners.push(listener);
  }

  snapshot(): Waste | undefined {
    if (!this.#address()) return this.demo ? demo() : undefined;
    return this.#current;
  }

  async find(postcode: string, houseNumber: number): Promise<WasteMatch[]> {
    const data = await this.#post('FetchAdress', { postCode: postcode, houseNumber: String(houseNumber) });
    return (data.dataList ?? []).map((a: any) => ({
      id: String(a.UniqueId),
      community: String(a.Community ?? ''),
      label: [a.Street, `${a.HouseNumber ?? houseNumber}${a.HouseLetter ?? ''}`, a.HouseNumberAddition].filter(Boolean).join(' '),
    }));
  }

  async refresh(): Promise<void> {
    clearTimeout(this.#timer);
    const address = this.#address();
    const request = ++this.#request;
    let next: Waste | undefined;
    if (address) {
      try {
        next = await this.#read(address);
      } catch (error) {
        log(`waste: ${(error as Error).message}`);
        // Keep the known dates, marked as not updated.
        next = this.#current?.address === address.label ? { ...this.#current, online: false } : undefined;
      }
    }
    if (request !== this.#request) return; // the address changed meanwhile
    this.#current = next;
    if (address) {
      this.#timer = setTimeout(() => void this.refresh(), next?.online ? REFRESH_MS : RETRY_MS);
      this.#timer.unref();
    }
    for (const listener of this.#listeners) listener();
  }

  async #read(address: WasteAddress): Promise<Waste> {
    const data = await this.#post('GetCalendar', {
      uniqueAddressID: address.id,
      community: address.community,
      startDate: dayOf(Date.now()),
      endDate: dayOf(Date.now() + 90 * 86_400_000),
    });
    if (!Array.isArray(data.dataList)) throw new Error('No calendar in the answer');
    const days = new Map<string, string[]>();
    for (const kind of data.dataList) {
      for (const date of kind.pickupDates ?? []) {
        const day = String(date).slice(0, 10);
        days.set(day, [...(days.get(day) ?? []), String(kind._pickupTypeText)]);
      }
    }
    const today = dayOf(Date.now());
    return {
      address: address.label,
      pickups: [...days]
        .filter(([date]) => date >= today)
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(0, 8)
        .map(([date, types]) => ({ date, types })),
      online: true,
      mock: false,
    };
  }

  async #post(endpoint: string, body: Record<string, string>): Promise<any> {
    const response = await this.#fetch(`${API}/${endpoint}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ companyCode: ALMERE, ...body }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`The waste calendar answered ${response.status}`);
    return response.json();
  }
}
