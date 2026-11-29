import { randomBytes } from 'node:crypto';
import { mkdir, writeFile, cp, realpath, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function prepareEndpoint(
  source: string,
  directory: string,
  domain: string,
  token = randomBytes(32).toString('base64url'),
) {
  if (
    domain.length > 253 ||
    !/^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/.test(domain)
  )
    throw new Error('Use a public DNS name only, such as chat.example.com');
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(token))
    throw new Error('Installation token must be at least 43 random URL-safe characters');
  const root = await realpath(source);
  let target = resolve(directory);
  const insideSource = (path: string) => path === root || path.startsWith(root + sep);
  if (insideSource(target))
    throw new Error('Keep endpoint token/config outside the application checkout');
  if (/[\r\n$]/.test(root + target))
    throw new Error('Choose installation paths without newlines or dollar signs');
  await mkdir(target, { recursive: true, mode: 0o700 });
  target = await realpath(target);
  if (insideSource(target))
    throw new Error('Keep endpoint token/config outside the application checkout');
  if ((await readdir(target)).length)
    throw new Error('Installation directory must be empty; existing configuration was not changed');
  const tokenFile = join(target, 'installation-token');
  await writeFile(tokenFile, token + '\n', { flag: 'wx', mode: 0o600 });
  await cp(join(root, 'deploy', 'compose.yaml'), join(target, 'compose.yaml'), {
    errorOnExist: true,
    force: false,
  });
  await cp(join(root, 'deploy', 'Caddyfile'), join(target, 'Caddyfile'), {
    errorOnExist: true,
    force: false,
  });
  const env =
    [
      'COMPOSE_PROJECT_NAME=pi-chat-endpoint',
      `PI_CHAT_SOURCE=${JSON.stringify(root)}`,
      `PI_CHAT_ENDPOINT_DOMAIN=${domain.toLowerCase()}`,
      `PI_CHAT_INSTALLATION_TOKEN=${token}`,
      `PI_CHAT_CADDYFILE=${JSON.stringify(join(target, 'Caddyfile'))}`,
    ].join('\n') + '\n';
  await writeFile(join(target, '.env'), env, { flag: 'wx', mode: 0o600 });
  return { directory: target, tokenFile, origin: `https://${domain.toLowerCase()}` };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (
      args.length % 2 ||
      args.some((arg, index) => index % 2 === 0 && !['--domain', '--directory'].includes(arg))
    )
      throw new Error(
        'Usage: npm run endpoint:install -- --domain chat.example.com [--directory /private/config/path]',
      );
    const value = (flag: string) => args[args.indexOf(flag) + 1];
    const result = await prepareEndpoint(
      fileURLToPath(new URL('../', import.meta.url)),
      args.includes('--directory')
        ? value('--directory')
        : join(homedir(), '.local', 'share', 'pi-chat-endpoint'),
      value('--domain') ?? '',
      process.env.CHAT_ENDPOINT_INSTALL_TOKEN,
    );
    const quote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;
    console.log(
      `Endpoint prepared: ${result.origin}\nPrivate installation token: ${result.tokenFile}\nRead the token locally and enter it on the server sign-in page; do not send it to participants.\nNo service was started or restarted.\nAfter pointing DNS to this server and opening TCP 80/443:\n  cd ${quote(result.directory)}\n  docker compose --project-name pi-chat-endpoint up -d --build\nThe existing local Pi Chat service is not modified. See deploy/README.md for credentials, backups and shutdown.`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Endpoint installation failed');
    process.exitCode = 1;
  }
}
