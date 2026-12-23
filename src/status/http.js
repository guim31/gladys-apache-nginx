// -----------------------------------------------------------------------------
// The one function that talks to the network: an HTTP(S) GET on node:http /
// node:https. Not on fetch: fetch cannot accept the self-signed certificate
// of one server only, node:https can, per request.
//
// The client takes this function as a parameter: the tests replace it with
// in-memory web servers (test/helpers/fakeServers.js).
// (Adapted from guim31/gladys-glances.)
// -----------------------------------------------------------------------------

import http from 'node:http';
import https from 'node:https';

// A status page weighs a few hundred bytes (nginx) to a few kB (the Apache
// scoreboard has one character per worker slot).
export const MAX_BODY_BYTES = 512 * 1024;

/**
 * @param {string} url absolute URL
 * @param {object} [options]
 * @param {Record<string, string>} [options.headers]
 * @param {boolean} [options.insecure] accept a certificate that does not verify (HTTPS only)
 * @param {number} [options.timeoutMs]
 * @returns {Promise<{ status: number, headers: Record<string, string>, body: string }>}
 */
export function httpRequest(url, { headers = {}, insecure = false, timeoutMs = 10_000 } = {}) {
  const target = new URL(url);
  const isHttps = target.protocol === 'https:';

  return new Promise((resolve, reject) => {
    const request = (isHttps ? https : http).request(
      target,
      {
        method: 'GET',
        headers,
        timeout: timeoutMs,
        // No connection pool: one short request per server and per cycle.
        agent: false,
        ...(isHttps ? { rejectUnauthorized: !insecure } : {}),
      },
      (response) => {
        const chunks = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            const error = new Error('Response too large');
            error.code = 'ERESPONSETOOLARGE';
            request.destroy(error);
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
        response.on('error', reject);
      },
    );
    request.on('timeout', () => {
      const error = new Error(`Timed out after ${timeoutMs} ms`);
      error.code = 'ETIMEDOUT';
      request.destroy(error);
    });
    request.on('error', reject);
    request.end();
  });
}
