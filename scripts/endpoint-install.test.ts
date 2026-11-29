import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { prepareEndpoint } from './endpoint-install.ts';

test('endpoint installer prepares private token/config and Compose files without starting services or overwriting data', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'chat-endpoint-install-'));
  const root = fileURLToPath(new URL('../', import.meta.url));
  try {
    const result = await prepareEndpoint(root, join(dir, 'config'), 'Chat.Example.com');
    assert.equal(result.origin, 'https://chat.example.com');
    const token = (await readFile(result.tokenFile, 'utf8')).trim();
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal((await stat(result.tokenFile)).mode & 0o777, 0o600);
    assert.equal((await stat(join(result.directory, '.env'))).mode & 0o777, 0o600);
    assert.match(
      await readFile(join(result.directory, '.env'), 'utf8'),
      new RegExp(`PI_CHAT_INSTALLATION_TOKEN=${token}`),
    );
    assert.match(
      await readFile(join(result.directory, 'compose.yaml'), 'utf8'),
      /network_mode: service:pi-chat/,
    );
    assert.match(await readFile(join(result.directory, 'Caddyfile'), 'utf8'), /127\.0\.0\.1:3040/);
    await assert.rejects(
      prepareEndpoint(root, result.directory, 'chat.example.com'),
      /must be empty/,
    );
    assert.equal((await readFile(result.tokenFile, 'utf8')).trim(), token);
    for (const domain of [
      'https://chat.example.com',
      'example.com;touch',
      'localhost',
      '../x',
      'example.com/path',
    ])
      await assert.rejects(prepareEndpoint(root, join(dir, 'bad'), domain), /DNS name/);
    await assert.rejects(
      prepareEndpoint(root, join(dir, 'weak'), 'chat.example.com', 'weak'),
      /random/,
    );
    await assert.rejects(
      prepareEndpoint(root, join(root, 'private-endpoint-config'), 'chat.example.com'),
      /outside the application checkout/,
    );
    const ignore = await readFile(join(root, '.dockerignore'), 'utf8');
    assert.ok(ignore.startsWith('*\n'));
    assert.match(ignore, /\*\*\/AGENTS\.md/);
    assert.match(ignore, /\*\*\/\.\*/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
