import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('private rooms, consent, layout, captures and expiry', async () => {
  const db = new PGlite();
  const host = '11111111-1111-1111-1111-111111111111';
  const guest = '22222222-2222-2222-2222-222222222222';
  const stranger = '33333333-3333-3333-3333-333333333333';
  const jpeg = 'data:image/jpeg;base64,' + Buffer.from([255,216,255,224,0,1,2,3,4,5,6,7]).toString('base64');
  async function as(uid, role = 'authenticated') {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid ?? '']);
    await db.exec('set role ' + role);
  }
  async function rpc(name, args = []) {
    const placeholders = args.map((_, i) => '$' + (i + 1)).join(',');
    const result = await db.query('select public.' + name + '(' + placeholders + ') as data', args);
    return result.rows[0].data;
  }
  try {
    // Simulate Supabase roles and auth.uid(); the rest is real PostgreSQL.
    await db.exec("create role anon; create role authenticated; create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;");
    await db.exec(await readFile(new URL('../supabase/01-together.sql', import.meta.url), 'utf8'));
    await as(null, 'anon');
    await assert.rejects(rpc('squish_create_room'), /permission denied/);
    await as(host);
    const created = await rpc('squish_create_room');
    const id = created.id;
    assert.equal(created.role, 'host'); assert.ok(created.invite);
    await assert.rejects(db.query('select * from squish_private.rooms'), /permission denied/);
    await assert.rejects(rpc('squish_start_room', [id]), /Both people/);
    await as(guest);
    const joined = await rpc('squish_join_room', [created.invite]);
    assert.equal(joined.role, 'guest'); assert.equal(joined.invite, null);
    await assert.rejects(rpc('squish_configure_room', [id, 'grid', 'pink']), /Only the host/);
    await assert.rejects(rpc('squish_start_room', [id]), /Only the room host/);
    await as(stranger);
    await assert.rejects(rpc('squish_join_room', [created.invite]), /invalid, full or expired/);
    for (const [fn, args] of [['squish_room_state',[id]],['squish_room_photos',[id]],['squish_upload_photo',[id,0,jpeg]],['squish_set_ready',[id,true]]]) {
      await assert.rejects(rpc(fn,args));
    }
    assert.equal(await rpc('squish_close_room', [id]), false);
    await as(host);
    await assert.rejects(rpc('squish_configure_room', [id,'duo','hk-cafe']), /does not fit/);
    await rpc('squish_set_ready', [id,true]);
    await as(guest); await rpc('squish_set_ready', [id,true]);
    await as(host);
    let config = await rpc('squish_configure_room', [id,'alternating','hk-cafe']);
    assert.equal(config.host_ready,false); assert.equal(config.guest_ready,false);
    await rpc('squish_set_ready', [id,true]);
    await as(guest); await rpc('squish_set_ready', [id,true]);
    await as(host);
    const started = await rpc('squish_start_room', [id]);
    assert.equal(started.rounds, 2); assert.ok(Date.parse(started.starts_at)>Date.parse(started.server_now));
    await assert.rejects(rpc('squish_upload_photo',[id,0,jpeg]),/Capture window closed/);
    await assert.rejects(rpc('squish_room_photos',[id]),/Both participants/);
    // Advance server capture time without waiting real seconds.
    await db.exec("reset role; update squish_private.rooms set starts_at=now()-interval '6 seconds'");
    await as(host);
    await assert.rejects(rpc('squish_upload_photo',[id,0,'bad']),/Invalid or oversized/);
    await rpc('squish_upload_photo',[id,0,jpeg]); await rpc('squish_upload_photo',[id,0,jpeg]);
    await rpc('squish_upload_photo',[id,1,jpeg]);
    await as(guest);
    await rpc('squish_upload_photo',[id,0,jpeg]);
    const complete = await rpc('squish_upload_photo',[id,1,jpeg]);
    assert.equal(complete.phase,'complete');
    const photos = await rpc('squish_room_photos',[id]);
    assert.deepEqual(photos.map(p=>[p.role,p.round]),[['host',0],['guest',0],['host',1],['guest',1]]);
    await as(host); assert.deepEqual(await rpc('squish_room_photos',[id]),photos);
    await as(stranger); await assert.rejects(rpc('squish_room_photos',[id]),/unavailable/);
    await db.exec("reset role; update squish_private.rooms set expires_at=now()-interval '1 second'");
    await as(host); await assert.rejects(rpc('squish_room_photos',[id]),/expired/);
    await db.exec("reset role; delete from squish_private.rooms where expires_at<=now()");
    assert.equal((await db.query('select count(*)::int as n from squish_private.photos')).rows[0].n,0);
  } finally { await db.close(); }
});
