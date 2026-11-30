import express from 'express';
import http, { type Server, type ClientRequest, type ServerResponse } from 'node:http';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { isIP, type Socket } from 'node:net';

const SESSION_MS = 12 * 60 * 60 * 1000;
const hash = (value: string) => createHash('sha256').update(value).digest();
const loopback = (host: string) => ['127.0.0.1', 'localhost', '[::1]'].includes(host);
export interface EndpointConfig {
  origin: string;
  token: string;
  port: number;
  enabled: boolean;
}
export function endpointConfig(env: NodeJS.ProcessEnv = process.env): EndpointConfig | undefined {
  if (!env.CHAT_ENDPOINT_ORIGIN && !env.CHAT_ENDPOINT_TOKEN && !env.CHAT_ENDPOINT_TOKEN_FILE) {
    if (env.CHAT_ENDPOINT_ENABLED === '1')
      throw new Error('Configure the server endpoint before enabling it');
    return;
  }
  if (env.CHAT_ENDPOINT_TOKEN && env.CHAT_ENDPOINT_TOKEN_FILE)
    throw new Error('Choose one installation token source');
  const token = env.CHAT_ENDPOINT_TOKEN_FILE
    ? readFileSync(env.CHAT_ENDPOINT_TOKEN_FILE, 'utf8').trim()
    : (env.CHAT_ENDPOINT_TOKEN ?? '');
  const port = Number(env.CHAT_ENDPOINT_PORT ?? 3040);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid endpoint port');
  return {
    origin: env.CHAT_ENDPOINT_ORIGIN ?? '',
    token,
    port,
    enabled: env.CHAT_ENDPOINT_ENABLED === '1',
  };
}
interface Options {
  config?: EndpointConfig;
  upstream: string;
  stateFile?: string;
  now?: () => number;
}
interface Proxy {
  request: ClientRequest;
  response: ServerResponse;
  path: string;
}

/** Owner-only gateway. The original API remains loopback-bound with its Host/Origin checks intact. */
export class EndpointGateway {
  private server?: Server;
  private starting?: Promise<unknown>;
  private sockets = new Set<Socket>();
  private proxies = new Set<Proxy>();
  private sessions = new Map<string, number>();
  private failures = new Map<string, number[]>();
  private enabled = false;
  private origin = '';
  private tokenHash?: Buffer;
  private upstream: URL;
  private now: () => number;
  constructor(private options: Options) {
    this.now = options.now ?? Date.now;
    this.upstream = new URL(options.upstream);
    if (
      this.upstream.protocol !== 'http:' ||
      !loopback(this.upstream.hostname) ||
      this.upstream.username ||
      this.upstream.password ||
      this.upstream.pathname !== '/' ||
      this.upstream.search ||
      this.upstream.hash
    )
      throw new Error('Endpoint upstream must be a fixed loopback HTTP origin');
    if (options.config) {
      const origin = new URL(options.config.origin);
      if (
        (origin.protocol !== 'https:' &&
          !(origin.protocol === 'http:' && loopback(origin.hostname))) ||
        origin.username ||
        origin.password ||
        origin.pathname !== '/' ||
        origin.search ||
        origin.hash
      )
        throw new Error(
          'Endpoint requires an HTTPS public origin (HTTP is only allowed on loopback)',
        );
      if (!/^[A-Za-z0-9_-]{43,128}$/.test(options.config.token))
        throw new Error(
          'Use a randomly generated installation token of at least 43 URL-safe characters',
        );
      this.origin = origin.origin;
      this.tokenHash = hash(options.config.token);
      this.enabled = options.config.enabled;
    }
    if (options.stateFile && existsSync(options.stateFile)) {
      try {
        const value = JSON.parse(readFileSync(options.stateFile, 'utf8'));
        if (typeof value.enabled !== 'boolean') throw new Error();
        this.enabled = !!options.config && value.enabled;
      } catch {
        throw new Error(
          'Invalid endpoint settings; restore endpoint-settings.json before starting',
        );
      }
    }
  }
  status() {
    return {
      configured: !!this.options.config,
      enabled: this.enabled && !!this.server?.listening,
      origin: this.origin || null,
    };
  }
  private persist() {
    if (!this.options.stateFile) return;
    const temporary = `${this.options.stateFile}.${randomBytes(8).toString('hex')}.tmp`;
    writeFileSync(temporary, JSON.stringify({ enabled: this.enabled }) + '\n', { mode: 0o600 });
    renameSync(temporary, this.options.stateFile);
  }
  async setEnabled(enabled: boolean) {
    if (!this.options.config) throw new Error('Install and configure the server endpoint first');
    if (enabled) await this.start();
    const previous = this.enabled;
    this.enabled = enabled;
    try {
      this.persist();
    } catch (error) {
      this.enabled = previous;
      throw error;
    }
    if (!enabled) {
      this.sessions.clear();
      for (const proxy of this.proxies)
        if (proxy.path !== '/api/endpoint') {
          proxy.request.destroy();
          proxy.response.destroy();
        }
    }
    return this.status();
  }
  private cookieName() {
    return this.origin.startsWith('https:') ? '__Host-pi-chat-session' : 'pi-chat-test-session';
  }
  private cookie(value: string, seconds: number) {
    return `${this.cookieName()}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${this.origin.startsWith('https:') ? '; Secure' : ''}`;
  }
  private authenticated(req: express.Request) {
    const value = (req.headers.cookie ?? '')
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${this.cookieName()}=`))
      ?.slice(this.cookieName().length + 1);
    const now = this.now();
    for (const [key, expiry] of this.sessions) if (expiry <= now) this.sessions.delete(key);
    return value && /^[A-Za-z0-9_-]{43}$/.test(value)
      ? this.sessions.get(hash(value).toString('hex'))
      : undefined;
  }
  private page(message = '', disabled = false) {
    return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chat for Pi — Server sign-in</title><style>body{margin:0;background:#111611;color:#d8e2d1;font:15px system-ui;display:grid;place-items:center;min-height:100dvh}main{width:min(390px,calc(100vw - 64px));padding:26px;border:1px solid #ffffff18;border-radius:16px;background:#1b211b}h1{font-size:24px}p{color:#95a48c;line-height:1.7;font-size:13px}label{display:block;font-size:12px;margin:24px 0 8px}input,button{box-sizing:border-box;width:100%;padding:12px;border:1px solid #b5d7a533;border-radius:7px;background:#111611;color:inherit}button{margin-top:12px;cursor:pointer;background:#b5d7a514}a{color:inherit}small{display:block;color:#89967f;line-height:1.7;margin-top:22px}</style><main><p>OWNER ENDPOINT</p><h1>Chat for Pi</h1><p>Your projects and Pi run on this server. Sign in only if you are its owner.</p>${message ? `<p role="alert">${message}</p>` : ''}${disabled ? '' : '<form method="post" action="/endpoint/login"><label for="token">Installation token</label><input id="token" name="token" type="password" autocomplete="current-password" required maxlength="128"><button>Sign in to server</button></form>'}<small>The installation token grants full owner access, including files and tool execution. It is not a Reader/Writer invitation. Never put it in a URL.</small></main></html>`;
  }
  async start() {
    if (!this.options.config || this.server?.listening) return this.status();
    const pending = (this.starting ??= this.listen());
    try {
      await pending;
      return this.status();
    } finally {
      if (this.starting === pending) this.starting = undefined;
    }
  }
  private async listen() {
    const app = express();
    app.disable('x-powered-by');
    app.use((req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Referrer-Policy', 'same-origin');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      );
      if (this.origin.startsWith('https:'))
        res.setHeader('Strict-Transport-Security', 'max-age=15552000');
      const host = req.headers.host?.toLowerCase();
      if (
        host !== new URL(this.origin).host ||
        !req.url.startsWith('/') ||
        req.url.startsWith('//') ||
        req.url.includes('\\')
      ) {
        res.status(403).json({ error: 'Endpoint host not allowed' });
        return;
      }
      if (
        (req.headers.origin && req.headers.origin !== this.origin) ||
        (!['GET', 'HEAD'].includes(req.method) && req.headers.origin !== this.origin)
      ) {
        res.status(403).json({ error: 'Endpoint origin not allowed' });
        return;
      }
      if (!['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'].includes(req.method)) {
        res.status(405).end();
        return;
      }
      if (!this.enabled) {
        if (req.path.startsWith('/api/')) {
          res.status(503).json({ error: 'Server endpoint is disabled' });
          return;
        }
        res
          .status(503)
          .type('html')
          .send(
            this.page(
              'This endpoint is disabled. Enable it from the local server or administrator console.',
              true,
            ),
          );
        return;
      }
      next();
    });
    app.post(
      '/endpoint/login',
      express.urlencoded({ extended: false, limit: '2kb', inflate: false }),
      (req, res) => {
        const now = this.now();
        for (const [key, times] of this.failures) {
          const recent = times.filter((at) => at > now - 60000);
          if (recent.length) this.failures.set(key, recent);
          else this.failures.delete(key);
        }
        // The listener is loopback-only. The supplied Caddy config overwrites this header.
        const forwarded = req.headers['x-forwarded-for'];
        const address =
          typeof forwarded === 'string' && isIP(forwarded)
            ? forwarded
            : (req.socket.remoteAddress ?? 'local');
        const key = this.failures.has(address) || this.failures.size < 256 ? address : 'overflow';
        const failures = this.failures.get(key) ?? [];
        if (failures.length >= 10) {
          res.setHeader('Retry-After', '60');
          res
            .status(429)
            .type('html')
            .send(this.page('Too many sign-in attempts. Try again in one minute.'));
          return;
        }
        const token = req.body?.token;
        if (
          typeof token !== 'string' ||
          token.length > 128 ||
          !timingSafeEqual(hash(token), this.tokenHash!)
        ) {
          this.failures.set(key, [...failures, now]);
          res
            .status(401)
            .type('html')
            .send(this.page('Sign-in failed. Check your installation token.'));
          return;
        }
        for (const [key, expiry] of this.sessions) if (expiry <= now) this.sessions.delete(key);
        if (this.sessions.size >= 32) {
          res
            .status(429)
            .type('html')
            .send(
              this.page('Too many active sessions. Restart the endpoint to sign out all sessions.'),
            );
          return;
        }
        const session = randomBytes(32).toString('base64url');
        this.sessions.set(hash(session).toString('hex'), now + SESSION_MS);
        res.setHeader('Set-Cookie', this.cookie(session, SESSION_MS / 1000));
        res.redirect(303, '/');
      },
    );
    app.post('/endpoint/logout', (req, res) => {
      const value = (req.headers.cookie ?? '')
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${this.cookieName()}=`))
        ?.slice(this.cookieName().length + 1);
      if (value) this.sessions.delete(hash(value).toString('hex'));
      res.setHeader('Set-Cookie', this.cookie('', 0));
      // Revoke existing streams as well as future requests from this browser.
      for (const proxy of this.proxies)
        if ((proxy as Proxy & { session?: string }).session === value) {
          proxy.request.destroy();
          proxy.response.destroy();
        }
      res.redirect(303, '/');
    });
    app.use((req, res) => {
      const expiry = this.authenticated(req);
      if (!expiry) {
        if (req.path.startsWith('/api/'))
          res.status(401).json({ error: 'Server sign-in required' });
        else res.type('html').send(this.page());
        return;
      }
      if (this.proxies.size >= 64) {
        res.status(503).json({ error: 'Endpoint connection limit reached' });
        return;
      }
      const limit =
        req.path.startsWith('/api/shared/') || /^\/api\/chats\/[^/]+\/files$/.test(req.path)
          ? 12 * 1024 * 1024
          : 1024 * 1024;
      if (Number(req.headers['content-length'] ?? 0) > limit) {
        res.status(413).end();
        return;
      }
      const headers: http.OutgoingHttpHeaders = {
        host: this.upstream.host,
        origin: this.upstream.origin,
        'x-pi-chat-endpoint': '1',
      };
      for (const name of [
        'accept',
        'content-type',
        'content-length',
        'last-event-id',
        'if-none-match',
        'range',
      ])
        if (req.headers[name]) headers[name] = req.headers[name];
      const request = http.request({
        hostname: this.upstream.hostname,
        port: this.upstream.port,
        method: req.method,
        path: req.originalUrl,
        headers,
      });
      const value = (req.headers.cookie ?? '')
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${this.cookieName()}=`))
        ?.slice(this.cookieName().length + 1);
      const proxy: Proxy & { session?: string } = {
        request,
        response: res,
        path: req.path,
        session: value,
      };
      this.proxies.add(proxy);
      const lease = setTimeout(
        () => {
          request.destroy();
          res.destroy();
        },
        Math.max(1, expiry - this.now()),
      );
      lease.unref();
      const cleanup = () => {
        clearTimeout(lease);
        this.proxies.delete(proxy);
      };
      res.on('close', () => {
        cleanup();
        request.destroy();
      });
      req.on('aborted', () => request.destroy());
      request.on('error', () => {
        cleanup();
        if (!res.headersSent) res.status(502).json({ error: 'Pi backend unavailable' });
        else res.destroy();
      });
      request.setTimeout(30000, () => request.destroy());
      request.on('response', (upstream) => {
        const blocked = new Set([
          'connection',
          'transfer-encoding',
          'keep-alive',
          'set-cookie',
          'cache-control',
          'content-security-policy',
          'x-frame-options',
          'referrer-policy',
          'strict-transport-security',
        ]);
        for (const [key, value] of Object.entries(upstream.headers))
          if (value !== undefined && !blocked.has(key)) res.setHeader(key, value);
        res.status(upstream.statusCode ?? 502);
        res.flushHeaders();
        upstream.on('error', () => res.destroy());
        upstream.pipe(res);
      });
      let size = 0;
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > limit) {
          req.unpipe(request);
          request.destroy();
          if (!res.headersSent) res.status(413).end();
          else res.destroy();
        }
      });
      req.pipe(request);
    });
    app.use(
      (
        _error: Error,
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction,
      ) => {
        res.status(400).json({ error: 'Invalid endpoint request' });
      },
    );
    const server = http.createServer(
      { requestTimeout: 30000, headersTimeout: 15000, keepAliveTimeout: 5000 },
      app,
    );
    server.maxConnections = 128;
    server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
    });
    server.on('upgrade', (_req, socket) => socket.destroy());
    server.on('connect', (_req, socket) => socket.destroy());
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.options.config!.port, '127.0.0.1', () => {
        server.removeListener('error', reject);
        resolve();
      });
    });
    this.server = server;
    if (new URL(this.origin).port === '0')
      this.origin = `${new URL(this.origin).protocol}//${new URL(this.origin).hostname}:${(server.address() as import('node:net').AddressInfo).port}`;
    try {
      this.persist();
    } catch (error) {
      this.enabled = false;
      await this.stop();
      throw error;
    }
    return this.status();
  }
  async stop() {
    this.sessions.clear();
    for (const proxy of this.proxies) {
      proxy.request.destroy();
      proxy.response.destroy();
    }
    for (const socket of this.sockets) socket.destroy();
    if (this.server)
      await new Promise<void>((resolve, reject) =>
        this.server!.close((error) => (error ? reject(error) : resolve())),
      );
    this.server = undefined;
  }
}
