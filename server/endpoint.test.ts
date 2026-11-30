import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Readable } from 'node:stream';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { EndpointGateway, endpointConfig } from './endpoint.js';
const TOKEN = 'a'.repeat(43),
  ORIGIN = 'https://pi.example.test';

async function fixture(stateFile?: string) {
  let now = Date.now();
  const calls: {
    host?: string;
    origin?: string;
    cookie?: string;
    marker?: string;
    path?: string;
  }[] = [];
  let gateway: EndpointGateway;
  const upstream = http.createServer((req, res) => {
    calls.push({
      host: req.headers.host,
      origin: req.headers.origin,
      cookie: req.headers.cookie,
      marker: req.headers['x-pi-chat-endpoint'] as string,
      path: req.url,
    });
    if (req.url === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('data: {"ready":true}\n\n');
      return;
    }
    if (req.url === '/api/endpoint' && req.method === 'PATCH') {
      req.resume();
      req.on('end', () => {
        void gateway.setEnabled(false).then((status) => {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(status));
        });
      });
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const upstreamOrigin = `http://127.0.0.1:${(upstream.address() as import('node:net').AddressInfo).port}`;
  gateway = new EndpointGateway({
    config: { origin: ORIGIN, token: TOKEN, port: 0, enabled: true },
    upstream: upstreamOrigin,
    stateFile,
    now: () => now,
  });
  await gateway.start();
  // Transport is loopback HTTP; HTTPS is terminated by Caddy in deployment. Test exact external Host/Origin independently.
  const address = (
    gateway as unknown as { server: http.Server }
  ).server.address() as import('node:net').AddressInfo;
  const url = `http://127.0.0.1:${address.port}`;
  const call = (path: string, init: RequestInit = {}) =>
    new Promise<Response>((resolve, reject) => {
      const headers = Object.fromEntries(
        new Headers({ Host: new URL(ORIGIN).host, ...(init.headers ?? {}) }).entries(),
      );
      const request = http.request(
        url + path,
        { method: init.method ?? 'GET', headers },
        (response) => {
          const responseHeaders = new Headers();
          for (const [key, value] of Object.entries(response.headers))
            if (value !== undefined)
              responseHeaders.set(key, Array.isArray(value) ? value.join(', ') : value);
          resolve(
            new Response(Readable.toWeb(response) as ReadableStream<Uint8Array>, {
              status: response.statusCode,
              headers: responseHeaders,
            }),
          );
        },
      );
      request.on('error', reject);
      request.end(init.body as string | undefined);
    });
  const login = async () => {
    const response = await call('/endpoint/login', {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: TOKEN }).toString(),
    });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), '/');
    const value = response.headers.get('set-cookie')!;
    assert.match(value, /__Host-pi-chat-session=/);
    assert.match(value, /HttpOnly/);
    assert.match(value, /SameSite=Strict/);
    assert.match(value, /Secure/);
    return value.split(';')[0];
  };
  return {
    gateway,
    call,
    login,
    calls,
    upstreamOrigin,
    advance: (ms: number) => {
      now += ms;
    },
    close: async () => {
      await gateway.stop();
      upstream.closeAllConnections();
      await new Promise<void>((resolve) => upstream.close(() => resolve()));
    },
  };
}

test('endpoint configuration is opt-in, HTTPS-only except loopback and never targets arbitrary upstreams', () => {
  assert.equal(endpointConfig({}), undefined);
  assert.throws(() => endpointConfig({ CHAT_ENDPOINT_ENABLED: '1' }), /Configure/);
  const make = (origin: string, token = TOKEN, upstream = 'http://127.0.0.1:3001') =>
    new EndpointGateway({ config: { origin, token, port: 3040, enabled: false }, upstream });
  assert.throws(() => make('http://public.example.test'), /HTTPS/);
  assert.throws(() => make('https://pi.example.test/path'), /HTTPS/);
  assert.throws(() => make(ORIGIN, 'weak'), /random/);
  assert.throws(() => make(ORIGIN, TOKEN, 'http://example.test'), /loopback/);
  assert.equal(JSON.stringify(make(ORIGIN).status()).includes(TOKEN), false);
});

test('owner authentication protects assets/API, enforces Host/Origin, isolates headers and signs out live streams', async () => {
  const f = await fixture();
  try {
    const page = await f.call('/');
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy') ?? '', /img-src [^;]*blob:/);
    assert.match(await page.text(), /Installation token/);
    assert.equal((await f.call('/api/chats')).status, 401);
    assert.equal(
      (await f.call('/api/chats', { headers: { Authorization: `Bearer ${TOKEN}` } })).status,
      401,
    );
    assert.equal(f.calls.length, 0);
    assert.equal((await f.call('/', { headers: { Host: 'evil.test' } })).status, 403);
    assert.equal((await f.call('/', { headers: { Origin: 'https://evil.test' } })).status, 403);
    assert.equal(
      (await f.call('/endpoint/login', { method: 'POST', body: 'token=' + TOKEN })).status,
      403,
    );
    assert.equal(
      (
        await f.call('/endpoint/login', {
          method: 'POST',
          headers: { Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'token=wrong',
        })
      ).status,
      401,
    );
    const cookie = await f.login();
    assert.equal((await f.call('/api/chats', { headers: { Cookie: cookie } })).status, 200);
    assert.deepEqual(f.calls.at(-1), {
      host: new URL(f.upstreamOrigin).host,
      origin: f.upstreamOrigin,
      cookie: undefined,
      marker: '1',
      path: '/api/chats',
    });
    assert.equal(
      (
        await f.call('/api/chats', {
          method: 'DELETE',
          headers: {
            Cookie: cookie,
            Origin: 'https://evil.test',
            'Content-Type': 'application/json',
          },
          body: '{}',
        })
      ).status,
      403,
    );
    const count = f.calls.length;
    assert.equal(
      (
        await f.call('/api/test', {
          method: 'POST',
          headers: { Cookie: cookie, Origin: ORIGIN, 'Content-Type': 'application/json' },
          body: 'x'.repeat(1024 * 1024 + 1),
        })
      ).status,
      413,
    );
    assert.equal(f.calls.length, count);
    const events = await f.call('/api/events', { headers: { Cookie: cookie } });
    assert.equal(events.headers.get('content-type'), 'text/event-stream');
    const reader = events.body!.getReader();
    assert.match(new TextDecoder().decode((await reader.read()).value), /ready/);
    const logout = await f.call('/endpoint/logout', {
      method: 'POST',
      headers: { Origin: ORIGIN, Cookie: cookie },
    });
    assert.equal(logout.status, 303);
    assert.match(logout.headers.get('set-cookie')!, /Max-Age=0/);
    await assert.rejects(reader.read());
    assert.equal((await f.call('/api/chats', { headers: { Cookie: cookie } })).status, 401);
  } finally {
    await f.close();
  }
});

test('disable persists across restart, returns its control response and invalidates sessions without stopping the backend', async () => {
  const root = mkdtempSync(join(tmpdir(), 'chat-endpoint-')),
    stateFile = join(root, 'endpoint-settings.json');
  const f = await fixture(stateFile);
  try {
    const cookie = await f.login();
    const result = await f.call('/api/endpoint', {
      method: 'PATCH',
      headers: { Origin: ORIGIN, Cookie: cookie, 'Content-Type': 'application/json' },
      body: '{"enabled":false}',
    });
    assert.equal(result.status, 200);
    assert.equal((await result.json()).enabled, false);
    assert.equal((await f.call('/api/chats', { headers: { Cookie: cookie } })).status, 503);
    assert.equal(JSON.parse(readFileSync(stateFile, 'utf8')).enabled, false);
    await f.gateway.setEnabled(true);
    assert.equal((await f.call('/api/chats', { headers: { Cookie: cookie } })).status, 401);
    await f.gateway.setEnabled(false);
    const restored = new EndpointGateway({
      config: { origin: ORIGIN, token: TOKEN, port: 0, enabled: true },
      upstream: f.upstreamOrigin,
      stateFile,
    });
    assert.equal(restored.status().enabled, false);
    writeFileSync(stateFile, '{broken');
    assert.throws(
      () => new EndpointGateway({ upstream: f.upstreamOrigin, stateFile }),
      /Invalid endpoint settings/,
    );
  } finally {
    await f.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('failed logins are bounded and expired cookies cannot access the API', async () => {
  const f = await fixture();
  try {
    for (let i = 0; i < 10; i++)
      assert.equal(
        (
          await f.call('/endpoint/login', {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'token=wrong',
          })
        ).status,
        401,
      );
    assert.equal(
      (
        await f.call('/endpoint/login', {
          method: 'POST',
          headers: { Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'token=' + TOKEN,
        })
      ).status,
      429,
    );
    f.advance(61000);
    const cookie = await f.login();
    f.advance(12 * 60 * 60 * 1000 + 1);
    assert.equal((await f.call('/api/chats', { headers: { Cookie: cookie } })).status, 401);
  } finally {
    await f.close();
  }
});
