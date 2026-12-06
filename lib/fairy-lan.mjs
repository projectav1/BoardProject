import { randomBytes, timingSafeEqual } from 'node:crypto';
import { BlockList, isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';

const privateAddresses = new BlockList();
privateAddresses.addSubnet('10.0.0.0', 8);
privateAddresses.addSubnet('172.16.0.0', 12);
privateAddresses.addSubnet('192.168.0.0', 16);

export function createLanAccess(requestedAddress, interfaces = networkInterfaces()) {
  const networks = new Map();
  for (const { address, internal, cidr } of Object.values(interfaces).flat()) {
    if (internal || !isIPv4(address) || !privateAddresses.check(address) || !cidr) continue;
    const prefix = Number(cidr.split('/')[1]);
    if (Number.isInteger(prefix) && prefix > 0 && prefix <= 32) networks.set(address, prefix);
  }
  const candidates = [...networks.keys()];
  const address = requestedAddress ?? (candidates.length === 1 ? candidates[0] : undefined);
  if (!networks.has(address)) {
    throw new Error(candidates.length ? `Yerel ağ adresini seç: --lan ${candidates.join(' veya --lan ')}` :
      'Yerel ağda kullanılabilecek özel bir IPv4 adresi bulunamadı.');
  }
  const subnet = new BlockList();
  subnet.addSubnet(address, networks.get(address));
  const password = randomBytes(18).toString('base64url');
  const expected = Buffer.from('atolye:' + password);
  return {
    address, password,
    accepts({ socket, headers }) {
      const { localAddress, localPort, remoteAddress } = socket;
      return localAddress === address && (headers.host === `${address}:${localPort}` || localPort === 80 && headers.host === address) &&
        isIPv4(remoteAddress) && privateAddresses.check(remoteAddress) && subnet.check(remoteAddress);
    },
    authorized({ headers }) {
      const match = /^Basic ([A-Za-z0-9+/=]+)$/i.exec(headers.authorization ?? '');
      if (!match || match[1].length !== Math.ceil(expected.length / 3) * 4) return false;
      const credentials = Buffer.from(match[1], 'base64');
      return credentials.length === expected.length && timingSafeEqual(credentials, expected);
    },
  };
}
