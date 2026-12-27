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
    assert.equal(created.role, 'host'); assert.ok(created.invite); assert.equal(created.attempt, 1);
    assert.ok(Date.parse(created.expires_at)-Date.parse(created.server_now)<=15*60*1000);
    await assert.rejects(db.query('select * from squish_private.rooms'), /permission denied/);
    await assert.rejects(rpc('squish_start_room', [id,1]), /Both people/);
    await as(guest);
    const joined = await rpc('squish_join_room', [created.invite]);
    assert.equal(joined.role, 'guest'); assert.equal(joined.invite, null);
    await assert.rejects(rpc('squish_configure_room', [id,1, 'grid', 'pink']), /Only the host/);
    await assert.rejects(rpc('squish_start_room', [id,1]), /Only the room host/);
    await as(stranger);
    await assert.rejects(rpc('squish_join_room', [created.invite]), /invalid, full or expired/);
    for (const [fn, args] of [['squish_room_state',[id]],['squish_room_photos',[id,1]],['squish_upload_photo',[id,1,0,jpeg]],['squish_set_ready',[id,1,true]]]) {
      await assert.rejects(rpc(fn,args));
    }
    assert.equal(await rpc('squish_close_room', [id]), false);
    await as(host);
    await assert.rejects(rpc('squish_configure_room', [id,1,'duo','hk-cafe']), /does not fit/);
    await rpc('squish_set_ready', [id,1,true]);
    await as(guest); await rpc('squish_set_ready', [id,1,true]);
    await as(host);
    let config = await rpc('squish_configure_room', [id,1,'alternating','hk-cafe']);
    assert.equal(config.host_ready,false); assert.equal(config.guest_ready,false);
    await rpc('squish_set_ready', [id,1,true]);
    await as(guest); await rpc('squish_set_ready', [id,1,true]);
    await as(host);
    const started = await rpc('squish_start_room', [id,1]);
    assert.equal(started.rounds, 2); assert.ok(Date.parse(started.starts_at)>Date.parse(started.server_now));
    await assert.rejects(rpc('squish_upload_photo',[id,1,0,jpeg]),/Capture window closed/);
    await assert.rejects(rpc('squish_room_photos',[id,1]),/Both participants/);
    // Advance server capture time without waiting real seconds.
    await db.exec("reset role; update squish_private.rooms set starts_at=now()-interval '6 seconds'");
    await as(host);
    await assert.rejects(rpc('squish_upload_photo',[id,1,0,'bad']),/Invalid or oversized/);
    await rpc('squish_upload_photo',[id,1,0,jpeg]); await rpc('squish_upload_photo',[id,1,0,jpeg]);
    await rpc('squish_upload_photo',[id,1,1,jpeg]);
    await as(guest);
    await rpc('squish_upload_photo',[id,1,0,jpeg]);
    const complete = await rpc('squish_upload_photo',[id,1,1,jpeg]);
    assert.equal(complete.phase,'complete');
    assert.ok(Date.parse(complete.expires_at)-Date.parse(complete.server_now)<=3600000);
    const photos = await rpc('squish_room_photos',[id,1]);
    assert.deepEqual(photos.map(p=>[p.role,p.round]),[['host',0],['guest',0],['host',1],['guest',1]]);
    await as(host); assert.deepEqual(await rpc('squish_room_photos',[id,1]),photos);
    await as(stranger); await assert.rejects(rpc('squish_room_photos',[id,1]),/unavailable/);
    await assert.rejects(rpc('squish_fail_room',[id,1]),/unavailable/);
    await assert.rejects(rpc('squish_reset_room',[id,1]),/unavailable/);
    await as(guest); await assert.rejects(rpc('squish_reset_room',[id,1]),/Only the room host/);
    // Reporting a late failure cannot destroy a completed strip.
    assert.equal((await rpc('squish_fail_room',[id,1])).phase,'complete');
    await as(host);
    const reset = await rpc('squish_reset_room',[id,1]);
    assert.equal(reset.attempt,2); assert.equal(reset.phase,'lobby');
    assert.equal(reset.host_ready,false); assert.equal(reset.guest_ready,false);
    assert.equal(reset.host_photos,0); assert.equal(reset.guest_photos,0);
    assert.equal(reset.invite,created.invite);
    await assert.rejects(rpc('squish_set_ready',[id,1,true]),/attempt changed/);
    await assert.rejects(rpc('squish_upload_photo',[id,1,0,jpeg]),/attempt changed/);
    await assert.rejects(rpc('squish_fail_room',[id,1]),/attempt changed/);
    await assert.rejects(rpc('squish_room_photos',[id,1]),/attempt changed/);
    await rpc('squish_set_ready',[id,2,true]);
    await as(guest); await rpc('squish_set_ready',[id,2,true]);
    await as(host); await rpc('squish_start_room',[id,2]);
    await as(guest);
    const failure = await rpc('squish_fail_room',[id,2]);
    assert.equal(failure.phase,'failed');
    assert.ok(Date.parse(failure.expires_at)-Date.parse(failure.server_now)<=3600000);
    await as(host); assert.equal((await rpc('squish_room_state',[id])).phase,'failed');
    await assert.rejects(rpc('squish_upload_photo',[id,2,0,jpeg]),/Capture window closed/);
    assert.equal((await rpc('squish_reset_room',[id,2])).attempt,3);
    await rpc('squish_set_ready',[id,3,true]);
    await as(guest); await rpc('squish_set_ready',[id,3,true]);
    await as(host); const third = await rpc('squish_start_room',[id,3]);
    assert.ok(Date.parse(third.expires_at)-Date.parse(third.starts_at)<=62*60*1000+10);
    // The server timeout remains visible for an hour, then expiry denies access.
    await db.exec("reset role; update squish_private.rooms set starts_at=now()-interval '121 seconds' where id='"+id+"'");
    await as(host); assert.equal((await rpc('squish_room_state',[id])).phase,'timed_out');
    assert.equal((await rpc('squish_reset_room',[id,3])).attempt,4);
    // Ten room creations, including this room, are permitted within ten minutes.
    for(let i=0;i<9;i++) { const other = await rpc('squish_create_room'); await rpc('squish_close_room',[other.id]); }
    await assert.rejects(rpc('squish_create_room'),/Room creation limit reached/);
    // Rerunning the migration is safe and does not reset the current room.
    await db.exec('reset role');
    await db.exec(await readFile(new URL('../supabase/01-together.sql', import.meta.url), 'utf8'));
    await as(host); assert.equal((await rpc('squish_room_state',[id])).attempt,4);
    await db.exec("reset role; update squish_private.rooms set expires_at=now()-interval '1 second'");
    await as(host); await assert.rejects(rpc('squish_room_photos',[id,4]),/expired/);
    await db.exec("reset role; delete from squish_private.rooms where expires_at<=now()");
    assert.equal((await db.query('select count(*)::int as n from squish_private.photos')).rows[0].n,0);
  } finally { await db.close(); }
});
