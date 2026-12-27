import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { FILTERS, applyFilter, toCss } from './filters';
import type { Filter } from './filters';
import { BORDERS, drawBorder, borderClass } from './photoBorders';
import type { BorderStyle } from './photoBorders';
import { TogetherPanel, initialInvite } from './together/TogetherPanel';
import { FRAME_CATEGORIES, ILLUSTRATED_FRAMES, prepareFrame, renderIllustratedStrip } from './illustratedFrames';
import type { IllustratedFrame, PreparedFrame } from './illustratedFrames';
import { drawOverlays, layoutOverlay } from './photoOverlays';
import type { OverlayItem } from './photoOverlays';

const STICKERS = ['💗', '⭐', '🎀', '🌸', '🫧', '🧸', '✨', '🍓', '♡', '😽', '🪽', '🍒', '🐰', '☁️', '💎', '🦋', '🌷', '🍡', '💌', '🌙'];
const FONTS = [
  { name: 'Cute', value: '"Nunito", sans-serif' },
  { name: 'Handwritten', value: '"Comic Sans MS", cursive' },
  { name: 'Serif', value: 'Georgia, serif' },
  { name: 'Typewriter', value: '"Courier New", monospace' },
  { name: 'Elegant', value: '"DM Sans", sans-serif' },
];
type Mode = 'single' | 'strip';
interface Shot { id: string; src: string; created: Date; strip?: boolean; together?: boolean; }

// crypto.randomUUID is missing on plain http pages, where the camera message still has to show.
let lastId = 0;
function newId() { return `${Date.now()}-${++lastId}`; }

function getContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw photos.');
  return ctx;
}
function cameraErrorMessage(error: unknown): string {
  if (!navigator.mediaDevices) return 'The camera only works on a secure page. Open the booth over https or on localhost.';
  switch (error instanceof DOMException ? error.name : '') {
    case 'NotAllowedError': return 'Camera access is needed. Allow camera permissions in your browser, then refresh.';
    case 'NotFoundError': return 'No camera found. Plug one in or try another device, then refresh.';
    case 'NotReadableError': return 'Your camera is busy. Close other apps that are using it, then refresh.';
    default: return 'The camera could not start. Refresh to try again.';
  }
}
export default function App() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const viewfinderRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLCanvasElement>(null);
  const overlaysRef = useRef<OverlayItem[]>([]);
  const stripPreviewRef = useRef<HTMLCanvasElement>(null);
  const stripPhotosRef = useRef<HTMLCanvasElement[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>(FILTERS[0]);
  const [overlays, setOverlays] = useState<OverlayItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showTimestamp, setShowTimestamp] = useState(true);
  const [border, setBorder] = useState<BorderStyle>('pink');
  const [illustrated, setIllustrated] = useState<IllustratedFrame | null>(null);
  const [preparedFrame, setPreparedFrame] = useState<PreparedFrame | null>(null);
  const [captureError, setCaptureError] = useState('');
  const [frameAttempt, setFrameAttempt] = useState(0);
  const [stripCount, setStripCount] = useState(0);
  const [shots, setShots] = useState<Shot[]>([]);
  const [countdown, setCountdown] = useState<number | '♡' | null>(null);
  const [busy, setBusy] = useState(false);
  const [together, setTogether] = useState(() => !!initialInvite());
  const [togetherActive, setTogetherActive] = useState(false);
  const [togetherLocked, setTogetherLocked] = useState(false);
  const [sharedOpening, setSharedOpening] = useState<{ frame: PreparedFrame; slot: number } | null>(null);
  const controlsLocked = busy || togetherLocked;
  const [mode, setMode] = useState<Mode>('single');
  const [clock, setClock] = useState(() => new Date());
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const activeFrame = together ? sharedOpening?.frame ?? null : preparedFrame?.definition.id === illustrated?.id ? preparedFrame : null;
  const slot = together ? sharedOpening?.slot ?? 0 : Math.min(stripCount, 3);
  const opening = activeFrame?.definition.windows[slot];
  const safeArea = activeFrame?.safeAreas[slot];
  const measureContext = useMemo(() => getContext(document.createElement('canvas')), []);


  useEffect(() => {
    const handleInvite = () => { if (initialInvite() && !busy) setTogether(true); };
    window.addEventListener('hashchange', handleInvite);
    return () => window.removeEventListener('hashchange', handleInvite);
  }, [busy]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    let active = true;
    let removeListeners = () => {};
    async function startCamera() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        });
        if (!active) { stream.getTracks().forEach(track => track.stop()); return; }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        const track = stream.getVideoTracks()[0];
        const update = () => {
          if (!active) return;
          const available = track?.readyState === 'live' && !track.muted && video.readyState >= 2 && !video.paused;
          setReady(available);
          setError(available ? '' : track?.readyState === 'ended'
            ? 'Camera disconnected. Reconnect it and refresh to start again.'
            : 'Camera interrupted. Check that your camera is available.');
        };
        for (const event of ['ended', 'mute', 'unmute']) track?.addEventListener(event, update);
        for (const event of ['playing', 'pause', 'waiting', 'emptied']) video.addEventListener(event, update);
        removeListeners = () => {
          for (const event of ['ended', 'mute', 'unmute']) track?.removeEventListener(event, update);
          for (const event of ['playing', 'pause', 'waiting', 'emptied']) video.removeEventListener(event, update);
        };
        video.srcObject = stream;
        await video.play();
        update();
      } catch (err) { if (active) setError(cameraErrorMessage(err)); }
    }
    startCamera();
    return () => {
      active = false;
      removeListeners();
      streamRef.current?.getTracks().forEach(track => track.stop());
    };
  }, []);

  useEffect(() => {
    if (!showTimestamp) {
      setOverlays(items => items.filter(item => item.kind !== 'timestamp'));
      return;
    }
    setOverlays(items => items.some(item => item.kind === 'timestamp') ? items : [
      ...items,
      { id: newId(), kind: 'timestamp', content: new Date().toLocaleString(), x: 76, y: 91, size: 2.5, font: FONTS[0].value, color: '#ffffff' },
    ]);
  }, [showTimestamp]);

  useEffect(() => {
    setOverlays(items => items.map(item => item.kind === 'timestamp' ? { ...item, content: clock.toLocaleString() } : item));
  }, [clock]);

  // A photo is taken after the countdown, so it reads the overlays as they are by then.
  useEffect(() => { overlaysRef.current = overlays; }, [overlays]);

  // Use the actual next opening in the live viewfinder. Draw overlays before
  // artwork, exactly as for the saved photo, with draggable hit targets above.
  useEffect(() => {
    const canvas = frameRef.current;
    if (!canvas) return;
    canvas.width = opening?.[2] ?? 1280;
    canvas.height = opening?.[3] ?? 960;
    const ctx = getContext(canvas);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (activeFrame && opening) {
      drawOverlays(ctx, overlays, safeArea);
      ctx.drawImage(activeFrame.artwork, ...opening, 0, 0, canvas.width, canvas.height);
    } else if (!illustrated && !together) drawBorder(ctx, border);
  }, [border, illustrated, activeFrame, opening, safeArea, overlays, together]);

  useEffect(() => {
    let active = true;
    setPreparedFrame(null);
    stripPhotosRef.current = [];
    setStripCount(0);
    if (illustrated) {
      prepareFrame(illustrated).then(frame => { if (active) setPreparedFrame(frame); }).catch(() => {
        if (active) setCaptureError('This frame could not load. Select it again to retry, or choose another frame.');
      });
    }
    return () => { active = false; };
  }, [illustrated, frameAttempt]);

  function chooseIllustrated(frame: IllustratedFrame) {
    setCaptureError('');
    if (illustrated?.id === frame.id) {
      if (!preparedFrame) setFrameAttempt(attempt => attempt + 1);
    } else setIllustrated(frame);
    setMode('strip');
  }

  function chooseSimpleBorder(style: BorderStyle) {
    setIllustrated(null);
    setBorder(style);
    setCaptureError('');
  }

  function addSticker(content: string) {
    const item: OverlayItem = { id: newId(), kind: 'sticker', content, x: 50, y: 50, size: 8, font: FONTS[0].value, color: '#ffffff' };
    setOverlays(items => [...items, item]);
    setSelectedId(item.id);
  }
  function updateSelected(patch: Partial<OverlayItem>) {
    if (controlsLocked || !selectedId) return;
    setOverlays(items => items.map(item => item.id === selectedId ? { ...item, ...patch } : item));
  }
  function moveOverlay(event: PointerEvent<HTMLElement>) {
    if (controlsLocked || !draggingId || !viewfinderRef.current) return;
    const view = viewfinderRef.current;
    const rect = view.getBoundingClientRect();
    const x = Math.max(2, Math.min(98, ((event.clientX - rect.left - view.clientLeft) / view.clientWidth) * 100));
    const y = Math.max(2, Math.min(98, ((event.clientY - rect.top - view.clientTop) / view.clientHeight) * 100));
    setOverlays(items => items.map(item => item.id === draggingId ? { ...item, x, y } : item));
  }
  function captureCanvas(preview = false, captureSlot = slot, captureFrame = activeFrame): HTMLCanvasElement | null {
    const video = videoRef.current;
    const track = streamRef.current?.getVideoTracks()[0];
    if (!video || video.readyState < 2 || video.paused || track?.readyState !== 'live' || track.muted) return null;
    const canvas = document.createElement('canvas');
    const target = captureFrame?.definition.windows[captureSlot];
    const aspect = target ? target[2] / target[3] : 4 / 3;
    const cropWidth = Math.min(video.videoWidth, video.videoHeight * aspect);
    const cropHeight = cropWidth / aspect;
    const width = target ? target[2] : Math.round(preview ? Math.min(320, cropWidth) : cropWidth);
    const height = target ? target[3] : Math.round(width / aspect);
    canvas.width = width; canvas.height = height;
    const ctx = getContext(canvas);
    ctx.save(); ctx.translate(canvas.width, 0); ctx.scale(-1, 1);
    ctx.drawImage(video, (video.videoWidth - cropWidth) / 2, (video.videoHeight - cropHeight) / 2, cropWidth, cropHeight, 0, 0, width, height);
    ctx.restore();
    applyFilter(ctx, filter);
    const takenAt = new Date().toLocaleString();
    drawOverlays(ctx, overlaysRef.current.map(item => item.kind === 'timestamp' ? { ...item, content: takenAt } : item), captureFrame?.safeAreas[captureSlot]);
    if (!illustrated && !together) drawBorder(ctx, border);
    return canvas;
  }
  function captureFrame(): string | null {
    return captureCanvas()?.toDataURL('image/png') ?? null;
  }

  // Preview the exact illustrated layout, including completed shots and the
  // next live pose. Capture uses the same compositor at full resolution.
  useEffect(() => {
    if (together || !preparedFrame || preparedFrame.definition.id !== illustrated?.id) return;
    function updatePreview() {
      const canvas = stripPreviewRef.current;
      if (!canvas || !preparedFrame) return;
      const photos = busy ? [...stripPhotosRef.current] : [];
      if (photos.length < 4 && ready) {
        const live = captureCanvas(true, photos.length);
        if (live) photos.push(live);
      }
      renderIllustratedStrip(canvas, preparedFrame, photos);
    }
    updatePreview();
    const timer = window.setInterval(updatePreview, 300);
    return () => window.clearInterval(timer);
  }, [preparedFrame, illustrated, ready, filter, busy, together]);

  const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
  async function runCountdown() {
    for (let n = 3; n > 0; n--) { setCountdown(n); await wait(700); }
    setCountdown('♡'); await wait(250); setCountdown(null);
  }
  async function takePhoto() {
    if (!ready || busy || illustrated || together) return;
    setBusy(true); await runCountdown();
    const photo = captureFrame();
    if (photo) setShots(current => [{ id: newId(), src: photo, created: new Date() }, ...current]);
    setBusy(false);
  }
  async function takeStrip() {
    if (!ready || busy || together || (illustrated && preparedFrame?.definition.id !== illustrated.id)) return;
    setCaptureError('');
    setBusy(true);
    if (illustrated && preparedFrame) {
      stripPhotosRef.current = [];
      setStripCount(0);
      try {
        for (let i = 0; i < 4; i++) {
          await runCountdown();
          const photo = captureCanvas(false, i);
          if (!photo) throw new Error('The camera stopped during the strip. Please try again.');
          stripPhotosRef.current.push(photo);
          setStripCount(i + 1);
          if (i < 3) await wait(450);
        }
        const canvas = document.createElement('canvas');
        renderIllustratedStrip(canvas, preparedFrame, stripPhotosRef.current);
        setShots(current => [{ id: newId(), src: canvas.toDataURL('image/png'), created: new Date(), strip: true }, ...current]);
      } catch (error) {
        setCaptureError(error instanceof Error ? error.message : 'Could not capture the illustrated strip.');
      } finally {
        setCountdown(null);
        stripPhotosRef.current = [];
        setBusy(false);
        setStripCount(0);
      }
      return;
    }
    const strip: string[] = [];
    for (let i = 0; i < 4; i++) {
      await runCountdown();
      const photo = captureFrame();
      if (photo) strip.push(photo);
      if (i < 3) await wait(450);
    }
    if (strip.length) {
      const images = await Promise.all(strip.map(src => new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Could not prepare the photo strip.'));
        img.src = src;
      })));
      const width = 640, height = 480;
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height * images.length + 36 * (images.length + 1);
      const ctx = getContext(canvas);
      ctx.fillStyle = '#fff9fd'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      images.forEach((img, i) => {
        const scale = Math.min(width / img.width, height / img.height);
        const w = img.width * scale, h = img.height * scale;
        const y = 36 + i * (height + 36);
        ctx.drawImage(img, (width - w) / 2, y + (height - h) / 2, w, h);
      });
      ctx.fillStyle = '#d77eae'; ctx.font = '24px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('✿ SQUISHIN SNAPSHOTS ✿', width / 2, canvas.height - 12);
      setShots(current => [{ id: newId(), src: canvas.toDataURL('image/png'), created: new Date(), strip: true }, ...current]);
    }
    setBusy(false);
  }
  function download(photo: Shot) {
    const link = document.createElement('a');
    link.href = photo.src; link.download = `squishin-snapshot-${photo.id}.png`; link.click();
  }
  function handleOverlayPointerDown(event: PointerEvent<HTMLButtonElement>, id: string) {
    event.preventDefault(); event.stopPropagation();
    if (controlsLocked) return;
    setSelectedId(id); setDraggingId(id);
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function handlePointerEnd() { setDraggingId(null); }

  const selected = overlays.find(item => item.id === selectedId) ?? null;
  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-mark">✿</div>
        <div><p className="eyebrow">YOUR LITTLE CORNER OF CUTE</p><h1>Squishin <span>Snapshots</span></h1></div>
        <div className="sparkle">✧ ˚</div>
      </header>
      <section className="intro">
        <p>Strike a pose, make a memory <span>♡</span></p>
        <small>A tiny Y2K-inspired photo booth for your big main-character moments.</small>
      </section>
      <nav className="booth-mode" aria-label="Booth mode">
        <button className={!together ? 'selected' : ''} aria-pressed={!together} disabled={busy || togetherActive} onClick={() => { setTogether(false); setCountdown(null); }}>📸 Solo snap</button>
        <button className={together ? 'selected' : ''} aria-pressed={together} disabled={busy || togetherActive} onClick={() => setTogether(true)}>💌 Squish Together</button>
      </nav>
      <section className="booth-layout">
        <div className="camera-card">
          <div className="card-heading"><span>LIVE VIEWFINDER</span><span className="live-dot">● LIVE</span></div>
          <div ref={viewfinderRef} className={`viewfinder ${opening ? "illustrated-viewfinder" : ""}`} style={opening ? { aspectRatio: `${opening[2]} / ${opening[3]}` } : undefined}
            onPointerMove={moveOverlay} onPointerUp={handlePointerEnd} onPointerCancel={handlePointerEnd}>
            <video ref={videoRef} autoPlay playsInline muted className={ready ? 'visible' : ''} style={{ filter: toCss(filter) }} />
            {!ready && <div className="camera-placeholder"><span>📸</span><p>{error || 'Waking up the camera…'}</p></div>}
            {countdown !== null && <div className="countdown">{countdown}</div>}
            {overlays.map(item => {
              const layout = opening ? layoutOverlay(measureContext, item, opening[2], opening[3], safeArea) : null;
              const style = opening && layout ? {
                left: `${layout.x / opening[2] * 100}%`, top: `${layout.y / opening[3] * 100}%`,
                width: `${layout.halfW * 200 / opening[2]}%`, height: `${layout.halfH * 200 / opening[3]}%`,
                color: 'transparent', textShadow: 'none', fontSize: `${layout.size / opening[2] * 100}cqw`,
              } : { left: `${item.x}%`, top: `${item.y}%`, fontSize: `${item.size}cqw`, color: item.color, fontFamily: item.font };
              return (
              <button key={item.id} type="button" className={`canvas-overlay ${item.kind} ${selectedId === item.id ? 'selected' : ''}`}
                style={style}
                onPointerDown={event => handleOverlayPointerDown(event, item.id)}
                onPointerMove={moveOverlay} onPointerUp={handlePointerEnd} onPointerCancel={handlePointerEnd}
                onClick={() => setSelectedId(item.id)} aria-label={item.kind === 'sticker' ? `Move sticker ${item.content}` : 'Move date and time'}>
                {item.content}
              </button>
            ); })}
            <canvas ref={frameRef} className="viewfinder-frame" width={1280} height={960} aria-hidden="true" />
          </div>
          {!together && <div className="capture-actions">
            <button className="capture-button" onClick={takePhoto} disabled={!ready || busy || !!illustrated}>◎ <span>Take photo</span></button>
            <button className="strip-button" onClick={takeStrip} disabled={!ready || busy || (!!illustrated && preparedFrame?.definition.id !== illustrated.id)}>▤ <span>4-shot strip</span></button>
          </div>}
          {together && <TogetherPanel cameraReady={ready} capture={(frame, index) => captureCanvas(false, index, frame)} onOpening={setSharedOpening} onCountdown={setCountdown}
            onSaved={src => setShots(current => [{ id: newId(), src, created: new Date(), strip: true, together: true }, ...current])}
            onActive={setTogetherActive} onLock={setTogetherLocked} />}
          {!together && captureError && <p className="capture-error" role="alert">{captureError}</p>}
          {!together && illustrated && <section className="illustrated-preview" aria-label="Illustrated strip preview">
            <h3>{illustrated.name}</h3>
            <p>{busy ? `Captured ${stripCount} of 4 shots` : "Live preview of the first photo opening — four poses, four individual frames."}</p>
            {preparedFrame?.definition.id === illustrated.id ? <canvas ref={stripPreviewRef} aria-label="Live photo strip preview" /> : <img src={illustrated.src} alt={illustrated.name} />}
          </section>}
          <p className="helper-text">{together ? '♡ Shared room photos are temporarily uploaded for your friend.' : '♡ Your photos stay in this browser session.'}</p>
        </div>
        <aside className="controls-card">
          <div className="control-section">
            <h2><span>01</span> Choose your vibe</h2>
            <div className="filter-grid">
              {FILTERS.map(item => <button key={item.name} disabled={controlsLocked} onClick={() => setFilter(item)} className={filter.name === item.name ? 'filter-option selected' : 'filter-option'}>
                <span className="filter-swatch" style={{ filter: toCss(item) }}>✿</span>{item.name}
              </button>)}
            </div>
          </div>
          <div className="control-section">
            <h2><span>02</span> Add your stickers</h2>
            <p className="section-hint">Tap an emoji to add it, then drag it around your photo ♡</p>
            <div className="sticker-grid">
              {STICKERS.map(item => <button key={item} disabled={controlsLocked} onClick={() => addSticker(item)} className="sticker-option">{item}</button>)}
            </div>
            <div className="editor-panel">
              <div className="editor-heading">Selected overlay {selected ? '✧' : '—'}</div>
              {selected ? <>
                <label className="range-label">Size <input type="range" disabled={controlsLocked} min="2" max={selected.kind === 'sticker' ? 16 : 6} step=".5" value={selected.size} onChange={event => updateSelected({ size: Number(event.target.value) })} /></label>
                {selected.kind !== 'sticker' && <>
                  <label className="field-label">Font
                    <select disabled={controlsLocked} value={selected.font} onChange={event => updateSelected({ font: event.target.value })}>{FONTS.map(font => <option key={font.name} value={font.value}>{font.name}</option>)}</select>
                  </label>
                  <label className="field-label">Colour <input type="color" disabled={controlsLocked} value={selected.color} onChange={event => updateSelected({ color: event.target.value })} /></label>
                </>}
                <button className="remove-overlay" disabled={controlsLocked || selected.kind === 'timestamp'} onClick={() => { setOverlays(items => items.filter(item => item.id !== selected.id)); setSelectedId(null); }}>Remove selected</button>
              </> : <small>Choose an overlay in the viewfinder to resize or edit it.</small>}
            </div>
          </div>
          <div className="control-section">
            <h2><span>03</span> Date & time</h2>
            <label className="timestamp-toggle">
              <input type="checkbox" checked={showTimestamp} disabled={controlsLocked} onChange={event => setShowTimestamp(event.target.checked)} />
              Show date and time
            </label>
            <p className="section-hint">Drag the date in the viewfinder. Select it to change its font, size and colour.</p>
          </div>
          {!together && <>
          <div className="control-section">
            <h2><span>04</span> Pick a frame</h2>
            <div className="border-grid">
              {BORDERS.map(item => <button key={item.value} disabled={busy} onClick={() => chooseSimpleBorder(item.value)} aria-pressed={!illustrated && border === item.value} className={!illustrated && border === item.value ? 'border-option selected' : 'border-option'}>
                <span className={`border-swatch ${borderClass(item.value)}`}>✿</span>{item.name}
              </button>)}
            </div>
            <p className="section-hint" style={{ marginTop: 10 }}>Illustrated designs automatically switch to four-shot mode.</p>
            {FRAME_CATEGORIES.map(category => <div key={category}>
              <h3 className="frame-category">{category}</h3>
              <div className="illustrated-grid">
                {ILLUSTRATED_FRAMES.filter(frame => frame.category === category).map(frame => <button key={frame.id} disabled={busy} onClick={() => chooseIllustrated(frame)} aria-pressed={illustrated?.id === frame.id} className={`border-option illustrated-option ${illustrated?.id === frame.id ? "selected" : ""}`}>
                  <img src={frame.src} alt="" loading="lazy" />{frame.name}
                </button>)}
              </div>
            </div>)}
          </div>
          <div className="control-section mode-section">
            <h2><span>05</span> Photo mode</h2>
            <div className="mode-switch">
              <button className={mode === 'single' ? 'active' : ''} disabled={busy} onClick={() => { setMode('single'); setIllustrated(null); setCaptureError(''); }}>Single snap</button>
              <button className={mode === 'strip' ? 'active' : ''} disabled={busy} onClick={() => setMode('strip')}>Photo strip</button>
            </div>
            <p>{mode === 'single' ? 'One perfect moment, just for you.' : 'Four silly poses in one keepsake strip.'}</p>
          </div>
          <button className="big-snap" disabled={!ready || busy || (!!illustrated && preparedFrame?.definition.id !== illustrated.id)} onClick={mode === 'single' ? takePhoto : takeStrip}>{busy ? 'Getting ready…' : 'Let’s squish & snap! ♡'}</button>
          </>}
        </aside>
      </section>
      <section className="gallery-section">
        <div className="gallery-heading"><div><p className="eyebrow">THE MEMORY BOX</p><h2>Your snapshots <span>♡</span></h2></div><span className="photo-count">{shots.length} {shots.length === 1 ? 'memory' : 'memories'}</span></div>
        {shots.length === 0 ? <div className="empty-gallery"><span>૮ ˶ᵔ ᵕ ᵔ˶ ა</span><p>Your cutest moments will show up here.</p><small>Go on… take your first snap!</small></div> :
          <div className="photo-grid">{shots.map(photo => <article className={photo.strip ? 'photo-item strip' : 'photo-item'} key={photo.id}><img src={photo.src} alt="Your photo booth snapshot" /><div className="photo-meta"><span>{photo.together ? 'SQUISH TOGETHER' : photo.strip ? '4-SHOT STRIP' : 'SINGLE SNAP'}</span><button onClick={() => download(photo)}>↓ Save</button></div></article>)}</div>}
      </section>
      <footer>Made with a little sparkle <span>✧</span> Squishin Snapshots</footer>
    </main>
  );
}

