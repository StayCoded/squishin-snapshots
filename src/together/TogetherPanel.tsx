import { useEffect, useRef, useState } from 'react';
import { Turnstile } from '@marsidev/react-turnstile';
import type { TurnstileInstance } from '@marsidev/react-turnstile';
import { ensureGuest, rooms, togetherEnabled } from './api';
import type { Layout, Room, RoomSample } from './api';
import { composeTogether, compressPhoto, frameOptions, LAYOUTS } from './composition';

const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function initialInvite(): string {
  const invite = new URLSearchParams(window.location.hash.slice(1)).get('join') ?? '';
  return UUID.test(invite) ? invite : '';
}
function parseInvite(value: string) {
  const trimmed = value.trim();
  if (UUID.test(trimmed)) return trimmed;
  try {
    const invite = new URLSearchParams(new URL(trimmed).hash.slice(1)).get('join') ?? '';
    if (UUID.test(invite)) return invite;
  } catch { /* show a friendly error below */ }
  throw new Error('Paste the full invitation link or room code.');
}
function inviteLink(invite: string) {
  const url = new URL(window.location.href);
  url.search = ''; url.hash = 'join=' + invite;
  return url.href;
}
function message(error: unknown) {
  const msg = error instanceof Error ? error.message : String((error as {message?: string})?.message ?? error);
  return msg.includes('Anonymous sign-ins are disabled') ? 'Anonymous sign-ins are not enabled in Supabase yet.' : msg;
}
interface Props {
  cameraReady: boolean;
  capture: () => HTMLCanvasElement | null;
  onCountdown: (value: number | '♡' | null) => void;
  onSaved: (src: string) => void;
  onActive: (active: boolean) => void;
  onLock: (locked: boolean) => void;
}

export function TogetherPanel(props: Props) {
  const [room, setRoom] = useState<Room | null>(null);
  const [invite, setInvite] = useState(initialInvite);
  const [pending, setPending] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const turnstileRef = useRef<TurnstileInstance | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState('');
  const [building, setBuilding] = useState(false);
  const [resultAttempt, setResultAttempt] = useState(0);
  const [connectionLost, setConnectionLost] = useState(false);
  const [armed, setArmed] = useState(false);
  const roomRef = useRef<Room | null>(null);
  const offsetRef = useRef(0);
  const pendingRef = useRef(false);
  const armedRef = useRef(false);
  const activeRef = useRef(true);
  const captureIdRef = useRef('');
  const captureFailedRef = useRef(false);
  const resultRef = useRef('');
  const propsRef = useRef(props);
  propsRef.current = props;

  function arm(value: boolean) {
    armedRef.current = value; setArmed(value);
  }
  function accept(sample: RoomSample, fresh = false) {
    if (!activeRef.current) return;
    const previous = roomRef.current;
    if (!fresh && (!previous || previous.id !== sample.room.id)) return;
    if (!fresh && previous && Date.parse(previous.server_now) > Date.parse(sample.room.server_now)) return;
    const next = sample.room;
    offsetRef.current = sample.offset;
    roomRef.current = next;
    setRoom(next);
    setConnectionLost(false);
    if (next.phase === 'lobby' && !(next.role === 'host' ? next.host_ready : next.guest_ready)) arm(false);
  }
  function resetRoom() {
    roomRef.current = null; setRoom(null); arm(false);
    captureIdRef.current = ''; captureFailedRef.current = false;
    resultRef.current = ''; setResult(''); propsRef.current.onCountdown(null);
    setConnectionLost(false); setNotice(''); setBuilding(false);
  }
  async function action(fn: () => Promise<void>) {
    if (pendingRef.current) return;
    pendingRef.current = true; setPending(true); setError('');
    try { await fn(); } catch (err) { if (activeRef.current) setError(message(err)); }
    finally { pendingRef.current = false; if (activeRef.current) setPending(false); }
  }
  useEffect(() => {
    activeRef.current = true;
    return () => { activeRef.current = false; armedRef.current = false; propsRef.current.onCountdown(null); propsRef.current.onActive(false); propsRef.current.onLock(false); };
  }, []);
  useEffect(() => { propsRef.current.onActive(!!room || pending); }, [room?.id, pending]);
  useEffect(() => {
    function onInvite() {
      const code = initialInvite();
      if (!code) return;
      const current = roomRef.current;
      if (current && current.phase !== 'complete' && current.phase !== 'timed_out') {
        setError('Close your current room before joining a new invitation.'); return;
      }
      if (current) resetRoom();
      setInvite(code); setError('');
    }
    window.addEventListener('hashchange', onInvite);
    return () => window.removeEventListener('hashchange', onInvite);
  }, []);
  useEffect(() => { propsRef.current.onLock(armed || room?.phase === 'capturing'); }, [armed, room?.phase]);

  // Only polls when a room is active. Server timestamps let both cameras aim
  // at the same future instant rather than starting a countdown on receipt.
  useEffect(() => {
    if (!room?.id || room.phase === 'complete' || room.phase === 'timed_out') return;
    const id = room.id;
    let stopped = false;
    let timer: number;
    async function poll() {
      if (!stopped && !pendingRef.current) {
        try {
          const sample = await rooms.state(id);
          if (!stopped && !pendingRef.current) accept(sample);
        } catch (err) {
          if (!stopped && roomRef.current?.id === id) {
            if (message(err).includes('Room closed, expired or unavailable')) {
              resetRoom(); setError('Your room was closed or expired.');
              return;
            }
            setConnectionLost(true);
          }
        }
      }
      if (!stopped) timer = window.setTimeout(poll, 900);
    }
    timer = window.setTimeout(poll, 900);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [room?.id, room?.phase]);

  // Consent is intentionally kept only in this tab. Reloading, closing the
  // room, or hiding the page must not result in unexpected camera captures.
  useEffect(() => {
    function handleVisibility() {
      if (!document.hidden || !armedRef.current) return;
      arm(false);
      const current = roomRef.current;
      if (current?.phase === 'lobby') void rooms.ready(current.id, false).then(s => accept(s)).catch(() => {});
      if (current?.phase === 'capturing') {
        captureFailedRef.current = true;
        propsRef.current.onCountdown(null);
        setError('Capture paused because this tab was hidden. Close this room and try again.');
      }
    }
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  useEffect(() => {
    if (props.cameraReady || !armedRef.current) return;
    arm(false);
    const current = roomRef.current;
    if (current?.phase === 'lobby') void rooms.ready(current.id, false).then(s => accept(s)).catch(() => {});
  }, [props.cameraReady]);

  useEffect(() => {
    if (room?.phase !== 'capturing' || !room.starts_at) return;
    const id = room.id, starts = Date.parse(room.starts_at), rounds = room.rounds;
    if (captureIdRef.current === id) return;
    captureIdRef.current = id;
    if (!armedRef.current || document.hidden) {
      setError('This tab did not consent to the capture. Close the room and start again.');
      return;
    }
    let stopped = false, round = 0;
    let timer: number, flash: number;
    const upload = async (index: number, jpeg: string) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (stopped || roomRef.current?.id !== id) return;
        try { accept(await rooms.upload(id, index, jpeg)); return; }
        catch (err) {
          if (attempt === 2 && !stopped) setError('Photo upload failed. ' + message(err));
          else await new Promise(resolve => window.setTimeout(resolve, 1000));
        }
      }
    };
    function tick() {
      if (stopped || roomRef.current?.id !== id || captureFailedRef.current) return;
      if (!armedRef.current || document.hidden || !propsRef.current.cameraReady) {
        captureFailedRef.current = true;
        propsRef.current.onCountdown(null);
        setError('Your camera or tab became unavailable. Please close the room and try again.');
        return;
      }
      const target = starts + round * 5000;
      const remaining = target - (Date.now() + offsetRef.current);
      if (remaining > 0) {
        propsRef.current.onCountdown(Math.max(1, Math.ceil(remaining / 1000)));
      } else {
        if (remaining < -1500) {
          captureFailedRef.current = true;
          propsRef.current.onCountdown(null);
          setError('The capture was missed, possibly due to a slow connection. Please try a new room.');
          return;
        }
        try {
          const canvas = propsRef.current.capture();
          if (!canvas) throw new Error('Camera is not ready.');
          const jpeg = compressPhoto(canvas);
          void upload(round, jpeg);
          round++;
          propsRef.current.onCountdown('♡');
          flash = window.setTimeout(() => propsRef.current.onCountdown(null), 350);
          if (round >= rounds) { arm(false); setNotice('Your photos are on their way! Waiting for your friend.'); return; }
        } catch (err) {
          captureFailedRef.current = true;
          propsRef.current.onCountdown(null);
          setError(message(err)); return;
        }
      }
      timer = window.setTimeout(tick, remaining > 0 ? Math.min(80, remaining) : 380);
    }
    tick();
    return () => { stopped = true; window.clearTimeout(timer); window.clearTimeout(flash); propsRef.current.onCountdown(null); };
  }, [room?.id, room?.starts_at, room?.phase]);

  useEffect(() => {
    if (room?.phase !== 'complete' || resultRef.current) return;
    let stopped = false;
    const current = room;
    async function finish() {
      if (stopped) return;
      setBuilding(true);
      try {
        const photos = await rooms.photos(current.id);
        const src = await composeTogether(current.layout, current.frame, photos);
        if (stopped || roomRef.current?.id !== current.id) return;
        resultRef.current = src; setResult(src);
        propsRef.current.onSaved(src);
        setNotice('Your shared strip is ready!'); setError('');
      } catch (err) {
        if (!stopped) setError('Could not finish the strip. ' + message(err));
      } finally { if (!stopped) setBuilding(false); }
    }
    void finish();
    return () => { stopped = true; };
  }, [room?.id, room?.phase, resultAttempt]);

  function connect(kind: 'create' | 'join') {
    void action(async () => {
      try { await ensureGuest(captchaToken || undefined); }
      finally { setCaptchaToken(''); turnstileRef.current?.reset(); }
      const sample = kind === 'create' ? await rooms.create() : await rooms.join(parseInvite(invite));
      resetRoom(); accept(sample, true);
      if (initialInvite()) history.replaceState(null, '', window.location.pathname + window.location.search);
    });
  }
  function configure(layout: Layout, frame: string) {
    if (!room) return;
    arm(false);
    void action(async () => accept(await rooms.configure(room.id, layout, frame)));
  }
  function readyToggle() {
    if (!room || !props.cameraReady) return;
    const next = !armedRef.current;
    if (!next) arm(false);
    void action(async () => {
      try {
        const sample = await rooms.ready(room.id, next);
        accept(sample);
        if (next && !document.hidden && propsRef.current.cameraReady && roomRef.current?.id === room.id) arm(true);
        else if (next) { arm(false); accept(await rooms.ready(room.id, false)); }
      } catch (err) { arm(false); throw err; }
    });
  }
  function closeRoom() {
    if (!room) return;
    if (!window.confirm('Close the room for both people? Temporary shared photos will be deleted. Make sure you have both saved your strip first.')) return;
    arm(false);
    captureFailedRef.current = true;
    propsRef.current.onCountdown(null);
    void action(async () => {
      await rooms.close(room.id);
      resetRoom();
    });
  }
  async function copy() {
    if (!room?.invite) return;
    try { await navigator.clipboard.writeText(inviteLink(room.invite)); setNotice('Invite link copied! ♡'); }
    catch { setNotice('Select and copy the invitation link below.'); }
  }
  function save() {
    if (!result) return;
    const link = document.createElement('a'); link.href = result; link.download = 'squish-together.png'; link.click();
  }

  if (!togetherEnabled) return <section className="together-card">
    <h2>Squish Together ♡</h2><p>The multiplayer booth is not connected yet. Solo mode is still available.</p>
  </section>;

  const myReady = room?.role === 'host' ? room.host_ready : room?.guest_ready;
  const bothReady = room?.host_ready && room.guest_ready;
  return <section className="together-card" aria-label="Squish Together room">
    <div className="together-heading"><div><h2>Squish Together <span>♡</span></h2><p>{room ? 'Two cameras, one little memory.' : 'Invite someone into your private photo booth.'}</p></div>
      {room && <span className="together-role">{room.role === 'host' ? 'Host · A' : 'Guest · B'}</span>}</div>
    {error && <p role="alert" className="capture-error">{error}</p>}
    {connectionLost && <p role="status" className="capture-error">Reconnecting… keep this tab open.</p>}
    {!room ? <div className="together-lobby">
      {turnstileSiteKey && <Turnstile ref={turnstileRef} siteKey={turnstileSiteKey} onSuccess={setCaptchaToken} onExpire={() => setCaptchaToken('')} onError={() => setCaptchaToken('')} options={{ size: 'flexible' }} />}
      <button className="together-primary" disabled={pending || (!!turnstileSiteKey && !captchaToken)} onClick={() => connect('create')}>{pending ? 'Connecting…' : '✧ Create a private room'}</button>
      <form onSubmit={e => { e.preventDefault(); connect('join'); }}>
        <label htmlFor="squish-invite">Join a friend</label>
        <div className="together-inline"><input id="squish-invite" placeholder="Paste their invitation link" value={invite} onChange={e => setInvite(e.target.value)} autoComplete="off" />
          <button type="submit" disabled={pending || !invite.trim() || (!!turnstileSiteKey && !captchaToken)}>Join</button></div>
      </form>
      <p className="together-hint">No sign-up needed. Each room holds two people. Just share the invitation privately.</p>
    </div> : <>
      {room.invite && room.phase === 'lobby' && <div className="together-invite"><label htmlFor="room-link">Your private invitation</label><div className="together-inline">
        <input id="room-link" readOnly value={inviteLink(room.invite)} onFocus={e => e.target.select()} />
        <button type="button" onClick={() => void copy()}>Copy link</button>
      </div></div>}
      <div className="together-people">
        {[{ name: 'Person A', detail: 'Host', joined: true, ready: room.host_ready, count: room.host_photos }, { name: 'Person B', detail: 'Guest', joined: room.guest_joined, ready: room.guest_ready, count: room.guest_photos }].map(person =>
          <div key={person.name} className={person.joined ? 'together-person joined' : 'together-person'}>
            <strong>{person.name}</strong><small>{person.detail}</small>
            <span>{!person.joined ? 'Waiting to join' : room.phase === 'lobby' ? person.ready ? '✓ Ready' : 'Choosing a pose' : `${person.count}/${room.rounds} captured`}</span>
          </div>)}
      </div>
      {room.phase === 'lobby' ? <>
        <div className="together-config">
          <label>Shared layout
            <select value={room.layout} disabled={pending || room.role !== 'host'} onChange={e => configure(e.target.value as Layout, 'pink')}>
              {LAYOUTS.map(l => <option key={l.value} value={l.value}>{l.name} — {l.detail}</option>)}
            </select>
          </label>
          <label>Shared frame
            <select value={room.frame} disabled={pending || room.role !== 'host'} onChange={e => configure(room.layout, e.target.value)}>
              {frameOptions(room.layout).map(f => <option key={f.value} value={f.value}>{f.name}</option>)}
            </select>
          </label>
        </div>
        <p className="together-hint">Choose your own filter, stickers and date stamp below. By pressing Ready, you agree to share your captured photos with the other person. Photos are accessible for up to 24 hours.</p>
        <div className="together-actions">
          <button className="together-primary" disabled={pending || !room.guest_joined || !props.cameraReady || connectionLost} onClick={readyToggle}>{armed && myReady ? '✓ Ready — undo' : 'I’m ready! ♡'}</button>
          {room.role === 'host' && <button className="together-primary" disabled={pending || !bothReady || !armed || connectionLost} onClick={() => void action(async () => accept(await rooms.start(room.id)))}>Start countdown</button>}
        </div>
      </> : room.phase === 'capturing' ? <p className="together-hint">Keep this tab visible and pose! Both cameras follow the shared countdown.</p> :
        room.phase === 'timed_out' ? <p role="alert" className="capture-error">The capture session timed out. Close the room and try again.</p> :
        <div className="together-result">
          {result ? <><img src={result} alt="Your shared photo strip" /><button className="together-primary" onClick={save}>↓ Save our strip</button></> :
            <><p>{building ? 'Putting your memories together…' : 'The strip could not be prepared on this device.'}</p>{!building && <button className="together-primary" onClick={() => setResultAttempt(n => n+1)}>Try again</button>}</>}
        </div>}
      {notice && <p className="together-hint" role="status">{notice}</p>}
      <button className="together-leave" disabled={pending} onClick={closeRoom}>Close room for both people</button>
    </>}
  </section>;
}
