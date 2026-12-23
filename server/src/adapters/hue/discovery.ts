// Finds Hue Bridges on the local network through mDNS (_hue._tcp).
import multicastDns from 'multicast-dns';

export interface Announcement {
  bridgeId: string;
  address: string;
}

export function findBridges(waitMs = 3000): Promise<Announcement[]> {
  return new Promise((resolve) => {
    const mdns = multicastDns();
    const found = new Map<string, Announcement>();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      mdns.destroy();
      resolve([...found.values()]);
    };
    mdns.on('error', finish);
    mdns.on('response', (response, sender) => {
      for (const record of [...response.answers, ...response.additionals]) {
        if (record.type !== 'TXT' || !record.name.includes('_hue._tcp')) continue;
        const text = [record.data].flat().map(String);
        const id = text.find((t) => t.toLowerCase().startsWith('bridgeid='))?.slice(9).toLowerCase();
        if (id) found.set(id, { bridgeId: id, address: sender.address });
      }
    });
    mdns.query([{ name: '_hue._tcp.local', type: 'PTR' }]);
    setTimeout(finish, waitMs);
  });
}
