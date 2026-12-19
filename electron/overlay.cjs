// SoniX OBS "now playing" overlay server.
// Tiny local-only web server on 127.0.0.1:45679 with three routes:
//   /overlay      transparent page for an OBS Browser Source
//   /state        JSON state (polled by the overlay page)
//   /art/<b64>    cover art for local-library songs (base64url of the file path)
const http = require('http')
const { ipcMain } = require('electron')

const HOST = '127.0.0.1'
const PORT = 45679
const OVERLAY_URL = `http://${HOST}:${PORT}/overlay`

let server = null
let starting = null
let getArtFn = null

let state = {
  title: '',
  artist: '',
  album: '',
  art: '',
  lyric: '',
  playing: false,
  position: 0,
  duration: 0,
  accent: '#ff7b24',
  updatedAt: 0,
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
}

function overlayHtml() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>SoniX Overlay</title>
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: transparent; overflow: hidden; font-family: Inter, "Segoe UI", system-ui, sans-serif; color: #fff; }
  .wrap { position: absolute; left: 28px; bottom: 28px; width: min(560px, calc(100vw - 56px)); }
  .card { display: flex; align-items: center; gap: 18px; padding: 16px 20px 16px 16px; border-radius: 22px; background: rgba(12, 9, 8, 0.78); border: 1px solid rgba(255, 255, 255, 0.16); border-color: color-mix(in srgb, var(--accent, #ff7b24) 55%, rgba(255, 255, 255, 0.14)); box-shadow: 0 18px 50px rgba(0, 0, 0, 0.55), 0 0 28px color-mix(in srgb, var(--accent, #ff7b24) 22%, transparent); backdrop-filter: blur(18px); }
  .art { width: 84px; height: 84px; border-radius: 14px; object-fit: cover; background: rgba(255, 255, 255, 0.08); flex: none; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5); }
  .art.hide { display: none; }
  .meta { flex: 1; min-width: 0; }
  .title { font-size: 21px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 2px 12px rgba(0, 0, 0, 0.7); }
  .artist { font-size: 13.5px; font-weight: 600; color: var(--accent, #ff7b24); margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .dots { display: flex; align-items: flex-end; gap: 3px; height: 18px; margin-top: 9px; }
  .dots i { display: block; width: 3px; height: 6px; border-radius: 2px; background: var(--accent, #ff7b24); opacity: 0.9; }
  .dots.playing i { animation: eq 0.8s ease-in-out infinite alternate; }
  .dots i:nth-child(2) { animation-delay: 0.15s; }
  .dots i:nth-child(3) { animation-delay: 0.3s; }
  .dots i:nth-child(4) { animation-delay: 0.45s; }
  @keyframes eq { from { height: 4px; } to { height: 17px; } }
  .lyric-box { margin-top: 12px; padding: 12px 18px; border-radius: 16px; background: rgba(12, 9, 8, 0.66); border: 1px solid rgba(255, 255, 255, 0.09); backdrop-filter: blur(14px); min-height: 22px; }
  .lyric { font-size: 17px; font-weight: 700; text-align: center; color: #fff; text-shadow: 0 2px 10px rgba(0, 0, 0, 0.7); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lyric.empty { opacity: 0.45; font-weight: 500; }
  .bar { margin-top: 8px; height: 4px; border-radius: 999px; background: rgba(255, 255, 255, 0.14); overflow: hidden; }
  .fill { height: 100%; width: 0%; border-radius: 999px; background: var(--accent, #ff7b24); box-shadow: 0 0 10px var(--accent, #ff7b24); transition: width 0.25s linear; }
  .brand { margin-top: 7px; font-size: 10px; letter-spacing: 2px; font-weight: 700; color: rgba(255, 255, 255, 0.45); text-align: right; }
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <img id="art" class="art hide" alt="" />
    <div class="meta">
      <div id="title" class="title">SoniX</div>
      <div id="artist" class="artist">Nothing playing</div>
      <div id="dots" class="dots"><i></i><i></i><i></i><i></i></div>
    </div>
  </div>
  <div class="lyric-box"><div id="lyric" class="lyric empty">Waiting for playback…</div></div>
  <div class="bar"><div id="fill" class="fill"></div></div>
  <div class="brand">SONIX</div>
</div>
<script>
(function () {
  var art = document.getElementById('art')
  var titleEl = document.getElementById('title')
  var artistEl = document.getElementById('artist')
  var lyricEl = document.getElementById('lyric')
  var dotsEl = document.getElementById('dots')
  var fillEl = document.getElementById('fill')
  var lastArt = ''
  function setText(el, v) { if (el.textContent !== v) el.textContent = v }
  function tick() {
    fetch('/state', { cache: 'no-store' }).then(function (r) { return r.json() }).then(function (s) {
      var accent = (typeof s.accent === 'string' && s.accent) ? s.accent : '#ff7b24'
      document.documentElement.style.setProperty('--accent', accent)
      setText(titleEl, s.title || 'SoniX')
      var artist = s.artist || ''
      if (!s.title) artist = 'Nothing playing'
      else if (!s.playing) artist = artist + '  ·  Paused'
      setText(artistEl, artist)
      var lyr = s.lyric || ''
      setText(lyricEl, lyr || (s.title ? 'Instrumental' : 'Waiting for playback…'))
      lyricEl.className = 'lyric' + (lyr ? '' : ' empty')
      dotsEl.className = 'dots' + (s.playing ? ' playing' : '')
      var pct = (s.duration > 0) ? Math.max(0, Math.min(1, s.position / s.duration)) : 0
      fillEl.style.width = (pct * 100).toFixed(2) + '%'
      var url = (typeof s.art === 'string') ? s.art : ''
      if (url !== lastArt) {
        lastArt = url
        if (url) { art.src = url; art.className = 'art' }
        else { art.removeAttribute('src'); art.className = 'art hide' }
      }
    }).catch(function () {})
  }
  art.addEventListener('error', function () { art.className = 'art hide' })
  tick()
  setInterval(tick, 400)
})()
</script>
</body>
</html>`
}

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(code, { ...CORS, 'Content-Type': 'application/json; charset=utf-8' })
  res.end(body)
}

function handleRequest(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS)
    return res.end()
  }
  let u
  try {
    u = new URL(req.url, `http://${HOST}:${PORT}`)
  } catch {
    return sendJson(res, 400, { error: 'Bad request' })
  }

  if (u.pathname === '/' || u.pathname === '/overlay') {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    })
    return res.end(overlayHtml())
  }

  if (u.pathname === '/state') {
    return sendJson(res, 200, state)
  }

  if (u.pathname.startsWith('/art/')) {
    let filePath = ''
    try {
      filePath = Buffer.from(decodeURIComponent(u.pathname.slice('/art/'.length)), 'base64url').toString('utf8')
    } catch {
      filePath = ''
    }
    if (!filePath || !getArtFn) return sendJson(res, 404, { error: 'No art' })
    Promise.resolve()
      .then(() => getArtFn(filePath))
      .then((art) => {
        if (!art || !art.data) {
          sendJson(res, 404, { error: 'No art' })
          return
        }
        res.writeHead(200, {
          'Content-Type': art.type || 'image/jpeg',
          'Cache-Control': 'public, max-age=3600',
          'Access-Control-Allow-Origin': '*',
        })
        res.end(art.data)
      })
      .catch(() => sendJson(res, 404, { error: 'No art' }))
    return
  }

  return sendJson(res, 404, { error: 'Not found' })
}

function startServer() {
  if (server) return Promise.resolve({ running: true, url: OVERLAY_URL })
  if (starting) return starting
  starting = new Promise((resolve) => {
    const s = http.createServer(handleRequest)
    s.on('error', (err) => {
      server = null
      starting = null
      try { s.close() } catch {}
      const msg = err && err.code === 'EADDRINUSE' ? 'Port 45679 is already in use' : (err && err.message) || String(err)
      resolve({ running: false, url: OVERLAY_URL, error: msg })
    })
    s.listen(PORT, HOST, () => {
      server = s
      starting = null
      console.log('SoniX OBS overlay ready on ' + OVERLAY_URL)
      resolve({ running: true, url: OVERLAY_URL })
    })
  })
  return starting
}

function stopServer() {
  if (starting) {
    starting.then(() => stopServer()).catch(() => {})
    return
  }
  if (!server) return
  const s = server
  server = null
  try { s.close() } catch {}
}

function registerOverlay(getArt) {
  getArtFn = getArt
  ipcMain.handle('overlay:configure', async (_e, enabled, nextState) => {
    if (nextState && typeof nextState === 'object') state = { ...state, ...nextState }
    if (!enabled) {
      stopServer()
      return { running: false, url: OVERLAY_URL }
    }
    return startServer()
  })
  ipcMain.on('overlay:state', (_e, nextState) => {
    if (nextState && typeof nextState === 'object') state = { ...state, ...nextState }
  })
}

module.exports = { registerOverlay, overlayHtml, PORT, OVERLAY_URL }
