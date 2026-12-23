// Finds MusicCast devices as the specification describes: an SSDP search for media
// renderers, then a check of each device description for Yamaha's control URL.
import { createSocket } from 'node:dgram';
import { networkInterfaces } from 'node:os';

const search = [
  'M-SEARCH * HTTP/1.1',
  'HOST: 239.255.255.250:1900',
  'MAN: "ssdp:discover"',
  'MX: 2',
  'ST: urn:schemas-upnp-org:device:MediaRenderer:1',
  '',
  '',
].join('\r\n');

export function isMusicCast(description: string): boolean {
  return /<manufacturer>\s*Yamaha Corporation\s*<\/manufacturer>/.test(description) && description.includes('X_yxcControlURL');
}

/** Addresses of the MusicCast devices that answer. */
export async function findSpeakers(waitMs = 3000): Promise<string[]> {
  const locations = new Map<string, string>(); // address -> description URL
  const own = Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((i) => i.family === 'IPv4' && !i.internal);

  await Promise.all(
    own.map(
      ({ address }) =>
        new Promise<void>((resolve) => {
          const socket = createSocket('udp4');
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            socket.close();
            resolve();
          };
          socket.on('error', finish);
          socket.on('message', (message, sender) => {
            const url = /^location:\s*(\S+)/im.exec(message.toString())?.[1];
            // Only fetch from the machine that answered.
            if (url && URL.parse(url)?.hostname === sender.address) locations.set(sender.address, url);
          });
          socket.bind(0, address, () => {
            socket.setMulticastInterface(address);
            socket.send(search, 1900, '239.255.255.250');
            setTimeout(finish, waitMs);
          });
        }),
    ),
  );

  const checked = await Promise.all(
    [...locations].map(async ([address, url]) => {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
        return isMusicCast(await response.text()) ? address : undefined;
      } catch {
        return undefined;
      }
    }),
  );
  return checked.filter((address) => address !== undefined);
}
