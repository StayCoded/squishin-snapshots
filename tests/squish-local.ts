// Try Squish Together on one computer, without a Supabase project:
//
//   npm run dev:together
//
// This is a Vite config that adds a small stand-in for Supabase to the normal
// dev server. The rooms run on the real SQL from supabase/01-together.sql, in
// an in-memory PostgreSQL (PGlite). Sign-in is simulated, so never put this
// online. Everything is forgotten when you stop it with Ctrl+C.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import { mergeConfig, type Plugin } from 'vite';
import appConfig from '../vite.config';

type Reply = [status: number, data: unknown];

// The app only accepts an https address, so the page sends requests for this
// made-up one back to the local server instead.
const FAKE_URL = 'https://squish-local.invalid';
// These take priority over anything in .env.local.
Object.assign(process.env, {
  VITE_SUPABASE_URL: FAKE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local_test',
  VITE_TOGETHER_ENABLED: 'true',
  VITE_TURNSTILE_SITE_KEY: '',
});

async function createDatabase() {
  const db = new PGlite();
  // Simulate Supabase roles and auth.uid(); the rest is real PostgreSQL.
  await db.exec(`
    create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
  `);
  await db.exec(await readFile('supabase/01-together.sql', 'utf8'));
  return db;
}

async function callFunction(db: PGlite, uid: string | null, name: string, args: Record<string, unknown>): Promise<Reply> {
  const keys = Object.keys(args);
  if (!keys.every(key => /^p_\w+$/.test(key))) return [400, { message: 'Unknown argument.' }];
  try {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid ?? '']);
    await db.exec(`set role ${uid ? 'authenticated' : 'anon'}`);
    const list = keys.map((key, i) => `${key} => $${i + 1}`).join(', ');
    const result = await db.query<{ data: unknown }>(`select public.${name}(${list}) as data`, keys.map(key => args[key]));
    return [200, result.rows[0].data];
  } catch (error) {
    const { message, code } = error as Error & { code?: string };
    return [400, { message, code }];
  } finally {
    await db.exec('reset role');
  }
}

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

function session(id: string) {
  const now = Math.floor(Date.now() / 1000), lifetime = 24 * 60 * 60;
  return {
    access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: id, role: 'authenticated', exp: now + lifetime })}.bG9jYWw`,
    token_type: 'bearer', expires_in: lifetime, expires_at: now + lifetime, refresh_token: id,
    user: { id, aud: 'authenticated', role: 'authenticated', is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
  };
}

function userId(request: IncomingMessage): string | null {
  try { return JSON.parse(Buffer.from(request.headers.authorization!.split('.')[1], 'base64url').toString()).sub ?? null; }
  catch { return null; }
}

// Sign-in is simulated, so only this computer's own pages may use the stand-in.
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]', '::1'];
const LOOPBACK_ADDRESSES = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const MAX_BODY = 1_000_000; // Bytes; the SQL caps a photo at 320,000 characters.

function refusal(request: IncomingMessage): Reply | null {
  const { host = '', origin, 'content-type': type = '' } = request.headers;
  let local = LOOPBACK_ADDRESSES.includes(request.socket.remoteAddress ?? '');
  try {
    local &&= LOOPBACK_HOSTS.includes(new URL(`http://${host}`).hostname);
    local &&= origin === undefined || new URL(origin).host === host;
  } catch { local = false; }
  if (!local) return [403, { message: 'The local stand-in only answers its own pages on this computer.' }];
  if (request.method !== 'POST') return [405, { message: 'Use POST.' }];
  if (!/^application\/json\s*(;|$)/i.test(type)) return [415, { message: 'Send JSON.' }];
  return null;
}

async function readBody(request: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function supabaseStandIn(): Plugin {
  return {
    name: 'squish-local-supabase',
    apply: 'serve',
    configResolved({ server: { host } }) {
      if (host && !(typeof host === 'string' && LOOPBACK_HOSTS.includes(host))) {
        throw new Error('dev:together has simulated sign-in, so it only runs on localhost. Remove the host option.');
      }
    },
    async configureServer(server) {
      const db = await createDatabase();
      server.httpServer?.once('close', () => void db.close());

      // One database connection is shared, so requests take turns.
      let queue: Promise<unknown> = Promise.resolve();
      function inTurn<T>(run: () => Promise<T>): Promise<T> {
        const result = queue.then(run);
        queue = result.catch(() => {});
        return result;
      }

      async function answer(request: IncomingMessage): Promise<Reply> {
        const refused = refusal(request);
        if (refused) return refused;
        const { pathname } = new URL(request.url!, 'http://localhost');
        const text = await readBody(request);
        if (text === null) return [413, { message: 'Too large.' }];
        const body = text ? JSON.parse(text) : {};
        if (pathname === '/auth/v1/signup') return [200, session(randomUUID())];
        if (pathname === '/auth/v1/token') return [200, session(body.refresh_token)];
        const name = pathname.match(/^\/rest\/v1\/rpc\/(squish_\w+)$/)?.[1];
        if (!name) return [404, { message: 'Not part of the local stand-in.' }];
        return inTurn(() => callFunction(db, userId(request), name, body));
      }

      server.middlewares.use((request, response, next) => {
        if (!/^\/(auth|rest)\/v1\//.test(request.url ?? '')) return next();
        answer(request).catch((error: Error): Reply => [500, { message: error.message }]).then(([status, data]) => {
          response.writeHead(status, { 'content-type': 'application/json' });
          response.end(JSON.stringify(data));
        });
      });

      console.log('\nSquish Together is running without Supabase.');
      console.log('Open the address below in a normal window and create a room, then open the invite link in an incognito window.');
    },
    transformIndexHtml: () => [{
      tag: 'script', injectTo: 'head-prepend',
      children: `{ const send = window.fetch; window.fetch = (input, init) =>
        send(typeof input === 'string' && input.startsWith('${FAKE_URL}/') ? input.slice(${FAKE_URL.length}) : input, init); }`,
    }],
  };
}

export default mergeConfig(appConfig, { plugins: [supabaseStandIn()] });
