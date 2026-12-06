// Minimal clamd client (INSTREAM) so evidence uploads are scanned by a real engine.
//
// The server has no dependencies, and clamd's INSTREAM protocol is a few frames of bytes:
// a "zINSTREAM\0" command, then [uint32 length][bytes] chunks, then a zero-length chunk. The
// daemon answers "stream: OK\0" or "stream: <signature> FOUND\0".
//
// Scanning is enabled by configuration (DQ_CLAMD_HOST). When it is enabled and the daemon is
// unreachable, the caller must refuse the upload: a scanner that silently fails open is worse
// than no scanner, because the notice and the pilot review both claim uploads are scanned.
import net from 'node:net';

const DEFAULT_PORT = 3310;
const DEFAULT_TIMEOUT = 20000;

export function clamScan(bytes, {host = process.env.DQ_CLAMD_HOST, port = Number(process.env.DQ_CLAMD_PORT || DEFAULT_PORT), timeout = DEFAULT_TIMEOUT} = {}) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({host, port});
    let reply = '';
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => finish(new Error('clamd scan timed out')), timeout);
    socket.on('connect', () => {
      socket.write('zINSTREAM\0');
      const length = Buffer.alloc(4);
      length.writeUInt32BE(bytes.length);
      socket.write(length);
      socket.write(bytes);
      socket.write(Buffer.alloc(4));
    });
    socket.on('data', chunk => { reply += chunk.toString('utf8'); });
    socket.on('end', () => finish(null, reply.replace(/\0/g, '').trim()));
    socket.on('error', error => finish(error));
  });
}

// True when clamd named a signature; the string is "stream: Name FOUND".
export const scanFoundSomething = reply => /FOUND/.test(reply || '');
