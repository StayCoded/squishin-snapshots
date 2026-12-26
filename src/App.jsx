import { useEffect, useRef, useState } from 'react';

const FILTERS = [
  { name: 'Original', value: 'none' },
  { name: 'Rosy', value: 'saturate(1.25) sepia(.12) hue-rotate(315deg)' },
  { name: 'Dreamy', value: 'brightness(1.12) saturate(.82) contrast(.92)' },
  { name: 'Bubblegum', value: 'saturate(1.5) hue-rotate(325deg)' },
  { name: 'Vintage', value: 'sepia(.28) contrast(.92) saturate(.8)' },
  { name: 'Cool', value: 'hue-rotate(18deg) saturate(.9) brightness(1.05)' },
];
const STICKERS = ['💗', '⭐', '🎀', '🌸', '🫧', '🧸', '✨', '🍓', '♡', '😽'];

export default function App() {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState(FILTERS[0]);
  const [sticker, setSticker] = useState('🎀');
  const [shots, setShots] = useState([]);
  const [countdown, setCountdown] = useState(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState('single');

  useEffect(() => {
    let active = true;
    async function startCamera() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        streamRef.current = stream;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setReady(true);
      } catch {
        setError('Camera access is needed. Allow camera permissions in your browser, then refresh.');
      }
    }
    startCamera();
    return () => {
      active = false;
      streamRef.current?.getTracks().forEach(track => track.stop());
    };
  }, []);

  function captureFrame() {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return null;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 960;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.filter = filter.value;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    ctx.restore();
    ctx.filter = 'none';
    ctx.font = `${Math.round(canvas.width * 0.13)}px serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sticker, canvas.width / 2, canvas.height * 0.18);
    ctx.fillStyle = 'rgba(255,255,255,.88)';
    ctx.font = `${Math.round(canvas.width * 0.025)}px sans-serif`;
    ctx.textAlign = 'right';
    ctx.fillText(new Date().toLocaleString(), canvas.width - 18, canvas.height - 20);
    return canvas.toDataURL('image/png');
  }

  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function runCountdown() {
    for (let n = 3; n > 0; n--) {
      setCountdown(n);
      await wait(700);
    }
    setCountdown('♡');
    await wait(250);
    setCountdown(null);
  }

  async function takePhoto() {
    if (!ready || busy) return;
    setBusy(true);
    await runCountdown();
    const photo = captureFrame();
    if (photo) setShots(current => [{ id: crypto.randomUUID(), src: photo, created: new Date() }, ...current]);
    setBusy(false);
  }

  async function takeStrip() {
    if (!ready || busy) return;
    setBusy(true);
    const strip = [];
    for (let i = 0; i < 4; i++) {
      await runCountdown();
      const photo = captureFrame();
      if (photo) strip.push(photo);
      if (i < 3) await wait(450);
    }
    if (strip.length) {
      const images = await Promise.all(strip.map(src => new Promise(resolve => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.src = src;
      })));
      const width = 640;
      const height = 820;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height * images.length + 36 * (images.length + 1);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff9fd';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      images.forEach((img, i) => {
        const scale = Math.max(width / img.width, height / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 36 + i * (height + 36), width, height);
        ctx.clip();
        ctx.drawImage(img, (width - w) / 2, 36 + i * (height + 36) + (height - h) / 2, w, h);
        ctx.restore();
      });
      ctx.fillStyle = '#d77eae';
      ctx.font = '24px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✿ SQUISHIN SNAPSHOTS ✿', width / 2, canvas.height - 12);
      setShots(current => [{ id: crypto.randomUUID(), src: canvas.toDataURL('image/png'), created: new Date(), strip: true }, ...current]);
    }
    setBusy(false);
  }

  function download(photo) {
    const link = document.createElement('a');
    link.href = photo.src;
    link.download = `squishin-snapshot-${photo.id}.png`;
    link.click();
  }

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

      <section className="booth-layout">
        <div className="camera-card">
          <div className="card-heading"><span>LIVE VIEWFINDER</span><span className="live-dot">● LIVE</span></div>
          <div className="viewfinder">
            <video ref={videoRef} autoPlay playsInline muted className={ready ? 'visible' : ''} />
            {!ready && <div className="camera-placeholder"><span>📸</span><p>{error || 'Waking up the camera…'}</p></div>}
            {countdown !== null && <div className="countdown">{countdown}</div>}
            <div className="viewfinder-sticker">{sticker}</div>
            <div className="viewfinder-date">{new Date().toLocaleDateString()}</div>
          </div>
          <div className="capture-actions">
            <button className="capture-button" onClick={takePhoto} disabled={!ready || busy}>◎ <span>Take photo</span></button>
            <button className="strip-button" onClick={takeStrip} disabled={!ready || busy}>▤ <span>4-shot strip</span></button>
          </div>
          <p className="helper-text">♡ Your photos stay in this browser session.</p>
        </div>

        <aside className="controls-card">
          <div className="control-section">
            <h2><span>01</span> Choose your vibe</h2>
            <div className="filter-grid">
              {FILTERS.map(item => <button key={item.name} onClick={() => setFilter(item)} className={filter.name === item.name ? 'filter-option selected' : 'filter-option'}>
                <span className="filter-swatch" style={{ filter: item.value }}>✿</span>{item.name}
              </button>)}
            </div>
          </div>
          <div className="control-section">
            <h2><span>02</span> Add a little something</h2>
            <div className="sticker-grid">
              {STICKERS.map(item => <button key={item} onClick={() => setSticker(item)} className={sticker === item ? 'sticker-option selected' : 'sticker-option'}>{item}</button>)}
            </div>
          </div>
          <div className="control-section mode-section">
            <h2><span>03</span> Photo mode</h2>
            <div className="mode-switch">
              <button className={mode === 'single' ? 'active' : ''} onClick={() => setMode('single')}>Single snap</button>
              <button className={mode === 'strip' ? 'active' : ''} onClick={() => setMode('strip')}>Photo strip</button>
            </div>
            <p>{mode === 'single' ? 'One perfect moment, just for you.' : 'Four silly poses in one keepsake strip.'}</p>
          </div>
          <button className="big-snap" disabled={!ready || busy} onClick={mode === 'single' ? takePhoto : takeStrip}>{busy ? 'Getting ready…' : 'Let’s squish & snap! ♡'}</button>
        </aside>
      </section>

      <section className="gallery-section">
        <div className="gallery-heading"><div><p className="eyebrow">THE MEMORY BOX</p><h2>Your snapshots <span>♡</span></h2></div><span className="photo-count">{shots.length} {shots.length === 1 ? 'memory' : 'memories'}</span></div>
        {shots.length === 0 ? <div className="empty-gallery"><span>૮ ˶ᵔ ᵕ ᵔ˶ ა</span><p>Your cutest moments will show up here.</p><small>Go on… take your first snap!</small></div> :
          <div className="photo-grid">{shots.map(photo => <article className="photo-item" key={photo.id}><img src={photo.src} alt="Your photo booth snapshot" /><div className="photo-meta"><span>{photo.strip ? '4-SHOT STRIP' : 'SINGLE SNAP'}</span><button onClick={() => download(photo)}>↓ Save</button></div></article>)}</div>}
      </section>
      <footer>Made with a little sparkle <span>✧</span> Squishin Snapshots</footer>
    </main>
  );
}