import assert from 'node:assert/strict';
import { request } from 'node:http';
import { after, before, test } from 'node:test';
import { createServer } from 'vite';

const start = server => createServer({ configFile: 'tests/squish-local.ts', logLevel: 'silent', server });
let server, address;

before(async () => {
  server = await start({ port: 0 });
  await server.listen();
  address = server.httpServer.address();
});
after(() => server?.close());

function send(path, { headers = {}, method = 'POST', body = '{}' } = {}) {
  const host = `localhost:${address.port}`;
  return new Promise((resolve, reject) => {
    const call = request({
      host: address.address, port: address.port, path, method,
      headers: { host, origin: `http://${host}`, 'content-type': 'application/json', ...headers },
    }, async response => {
      let text = '';
      for await (const chunk of response) text += chunk;
      resolve({ status: response.statusCode, data: JSON.parse(text) });
    });
    call.on('error', reject);
    call.end(body);
  });
}

test('a page on localhost can sign in and create a room', async () => {
  const guest = await send('/auth/v1/signup');
  assert.equal(guest.status, 200);
  const room = await send('/rest/v1/rpc/squish_create_room', { headers: { authorization: `Bearer ${guest.data.access_token}` } });
  assert.equal(room.status, 200);
  assert.equal(room.data.role, 'host');
});

test('other sites and unexpected requests are refused', async () => {
  const other = { host: 'other.example', origin: 'https://other.example' };
  for (const path of ['/auth/v1/signup', '/rest/v1/rpc/squish_create_room']) {
    assert.equal((await send(path, { headers: other })).status, 403);
    assert.equal((await send(path, { headers: { host: other.host } })).status, 403);
    assert.equal((await send(path, { headers: { origin: other.origin } })).status, 403);
    assert.equal((await send(path, { headers: { origin: 'null' } })).status, 403);
    assert.equal((await send(path, { headers: { 'content-type': 'text/plain' } })).status, 415);
    assert.equal((await send(path, { method: 'PUT' })).status, 405);
    assert.equal((await send(path, { body: JSON.stringify({ p: 'x'.repeat(1_000_000) }) })).status, 413);
  }
});

test('it will not start on a network address', async () => {
  for (const host of [true, '0.0.0.0']) await assert.rejects(start({ host }), /only runs on localhost/);
});
