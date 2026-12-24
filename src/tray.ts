type TrayState = {
  title: string
  artist: string
  art: string
  playing: boolean
  position: number
  duration: number
  volume: number
  muted: boolean
  shuffle: boolean
  repeatMode: 'off' | 'all' | 'one'
}

type TrayCommand =
  | { action: 'toggle' | 'next' | 'prev' | 'shuffle' | 'repeat' | 'mute' }
  | { action: 'seek'; value: number }
  | { action: 'volume'; value: number }

declare global {
  interface Window {
    sonixTray: {
      getState: () => Promise<TrayState>
      onState: (callback: (state: TrayState) => void) => () => void
      command: (command: TrayCommand) => void
      openMain: () => void
      close: () => void
    }
  }
}

const root = document.querySelector<HTMLDivElement>('#tray-root')
if (!root) throw new Error('Tray menu root element was not found.')

const icon = (name: string) => {
  const paths: Record<string, string> = {
    previous: '<path d="M19 5.5v13L9.5 12 19 5.5Z" fill="currentColor"/><path d="M5 5.5v13"/>',
    next: '<path d="M5 5.5v13l9.5-6.5L5 5.5Z" fill="currentColor"/><path d="M19 5.5v13"/>',
    play: '<path d="m8 5 11 7-11 7z" fill="currentColor" stroke="none"/>',
    pause: '<path d="M8 5h3v14H8zM15 5h3v14h-3z" fill="currentColor" stroke="none"/>',
    shuffle: '<path d="m16 3 5 0 0 5M4 20 21 3M4 4l5 5m3 3 4 4m0 0h5v-5"/>',
    repeat: '<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3"/>',
    volume: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12"/>',
    mute: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 5 6m0-6-5 6"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    open: '<path d="M14 3h7v7m-1-6-9 9"/><path d="M19 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h6"/>',
  }
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || ''}</svg>`
}

const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const minutes = Math.floor(seconds / 60)
  return `${minutes}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
}

root.innerHTML = `
  <main class="flyout" aria-label="SoniX player menu">
    <header class="topline">
      <div class="brand"><span class="brand-mark">S</span><span>SONIX <small>PLAYER</small></span></div>
      <button class="icon-button close-button" aria-label="Close menu">${icon('close')}</button>
    </header>
    <section class="now-playing">
      <div class="art-wrap"><img class="art" alt="" /><span class="art-fallback">♫</span></div>
      <div class="track-meta"><strong class="track-title">Nothing playing</strong><span class="track-artist">Choose a track in SoniX</span></div>
      <span class="playing-indicator" aria-hidden="true"><i></i><i></i><i></i></span>
    </section>
    <div class="progress-row">
      <span class="elapsed">0:00</span>
      <input class="seek" type="range" min="0" max="1000" value="0" aria-label="Seek position" />
      <span class="remaining">0:00</span>
    </div>
    <section class="controls" aria-label="Playback controls">
      <button class="mode-button shuffle-button" aria-label="Toggle shuffle">${icon('shuffle')}</button>
      <button class="transport previous-button" aria-label="Previous track">${icon('previous')}</button>
      <button class="play-button" aria-label="Play">${icon('play')}</button>
      <button class="transport next-button" aria-label="Next track">${icon('next')}</button>
      <button class="mode-button repeat-button" aria-label="Cycle repeat">${icon('repeat')}</button>
    </section>
    <section class="volume-row">
      <button class="volume-icon" aria-label="Mute or unmute">${icon('volume')}</button>
      <input class="volume" type="range" min="0" max="100" value="82" aria-label="Volume" />
      <span class="volume-value">82%</span>
    </section>
    <footer><span class="status"><i></i><span>Ready</span></span><button class="open-button">${icon('open')} Open SoniX</button></footer>
  </main>
`

const $ = <T extends HTMLElement>(selector: string) => {
  const element = root!.querySelector<T>(selector)
  if (!element) throw new Error(`Tray menu element not found: ${selector}`)
  return element
}

const art = $('img.art') as HTMLImageElement
art.addEventListener('error', () => {
  art.classList.remove('visible')
  artFallback.classList.remove('hidden')
})
const artFallback = $('.art-fallback')
const title = $('.track-title')
const artist = $('.track-artist')
const elapsed = $('.elapsed')
const remaining = $('.remaining')
const seek = $('input.seek') as HTMLInputElement
const volume = $('input.volume') as HTMLInputElement
const volumeValue = $('.volume-value')
const playButton = $('.play-button')
const shuffleButton = $('.shuffle-button')
const repeatButton = $('.repeat-button')
const status = $('.status span')
let latestState: TrayState = {
  title: '',
  artist: '',
  art: '',
  playing: false,
  position: 0,
  duration: 0,
  volume: 0.82,
  muted: false,
  shuffle: false,
  repeatMode: 'off',
}
let seeking = false
let changingVolume = false

function render(state: TrayState) {
  latestState = state
  title.textContent = state.title || 'Nothing playing'
  artist.textContent = state.artist || 'Choose a track in SoniX'
  if (state.art && art.src !== state.art) art.src = state.art
  if (!state.art) art.removeAttribute('src')
  artFallback.classList.toggle('hidden', !!state.art)
  art.classList.toggle('visible', !!state.art)
  playButton.innerHTML = icon(state.playing ? 'pause' : 'play')
  playButton.setAttribute('aria-label', state.playing ? 'Pause' : 'Play')
  $('.playing-indicator').classList.toggle('active', state.playing)
  shuffleButton.classList.toggle('active', state.shuffle)
  repeatButton.classList.toggle('active', state.repeatMode !== 'off')
  repeatButton.title = `Repeat ${state.repeatMode}`
  status.textContent = state.playing ? 'Playing' : state.title ? 'Paused' : 'Ready'
  $('.status').classList.toggle('active', state.playing)
  const duration = Math.max(0, state.duration || 0)
  if (!seeking) seek.value = String(duration ? Math.round((state.position / duration) * 1000) : 0)
  elapsed.textContent = formatTime(state.position)
  remaining.textContent = `-${formatTime(Math.max(0, duration - state.position))}`
  if (!changingVolume) volume.value = String(Math.round(state.volume * 100))
  const effectiveVolume = state.muted ? 0 : Math.round(state.volume * 100)
  volumeValue.textContent = `${effectiveVolume}%`
  volume.style.setProperty('--volume-fill', `${effectiveVolume}%`)
  $('.volume-icon').innerHTML = icon(state.muted || state.volume === 0 ? 'mute' : 'volume')
}

window.sonixTray.onState(render)
void window.sonixTray.getState().then(render)

$('.close-button').addEventListener('click', () => window.sonixTray.close())
$('.open-button').addEventListener('click', () => window.sonixTray.openMain())
$('.play-button').addEventListener('click', () => window.sonixTray.command({ action: 'toggle' }))
$('.previous-button').addEventListener('click', () => window.sonixTray.command({ action: 'prev' }))
$('.next-button').addEventListener('click', () => window.sonixTray.command({ action: 'next' }))
shuffleButton.addEventListener('click', () => window.sonixTray.command({ action: 'shuffle' }))
repeatButton.addEventListener('click', () => window.sonixTray.command({ action: 'repeat' }))
$('.volume-icon').addEventListener('click', () => {
  window.sonixTray.command({ action: 'mute' })
})
seek.addEventListener('input', () => {
  seeking = true
  const seconds = (Number(seek.value) / 1000) * latestState.duration
  elapsed.textContent = formatTime(seconds)
  remaining.textContent = `-${formatTime(Math.max(0, latestState.duration - seconds))}`
})
seek.addEventListener('change', () => {
  const seconds = (Number(seek.value) / 1000) * latestState.duration
  seeking = false
  window.sonixTray.command({ action: 'seek', value: seconds })
})
volume.addEventListener('input', () => {
  changingVolume = true
  const value = Number(volume.value)
  volumeValue.textContent = `${value}%`
  volume.style.setProperty('--volume-fill', `${value}%`)
  window.sonixTray.command({ action: 'volume', value: value / 100 })
})
volume.addEventListener('change', () => {
  changingVolume = false
})

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') window.sonixTray.close()
})

const style = document.createElement('style')
style.textContent = `
  :root{font-family:Inter,"Segoe UI",sans-serif;color:#f5f6fa;background:#11131a;font-synthesis:none}
  *{box-sizing:border-box}
  html,body,#tray-root{width:100%;height:100%;margin:0;overflow:hidden}
  body{background:transparent}
  .flyout{height:100%;padding:18px 18px 14px;background:radial-gradient(ellipse at 12% 0%,rgba(159,133,255,.16),transparent 42%),linear-gradient(150deg,#1c1e28,#12141b 70%);border:1px solid rgba(255,255,255,.11);border-radius:16px;box-shadow:0 18px 44px rgba(0,0,0,.48),inset 0 1px 0 rgba(255,255,255,.09);display:flex;flex-direction:column;gap:15px;-webkit-app-region:drag}
  button,input{-webkit-app-region:no-drag;font:inherit}
  .topline,footer{display:flex;align-items:center;justify-content:space-between}
  .brand{display:flex;align-items:center;gap:9px;font-size:11px;font-weight:800;letter-spacing:.13em}
  .brand small{margin-left:5px;color:rgba(255,255,255,.42);font-size:8px;letter-spacing:.12em}
  .brand-mark{display:grid;place-items:center;width:25px;height:25px;border:1px solid rgba(196,177,255,.44);border-radius:9px;background:linear-gradient(145deg,rgba(174,151,255,.3),rgba(174,151,255,.08));color:#d7caff;font-size:14px}
  button{color:inherit;border:0;cursor:pointer}
  .icon-button,.mode-button,.transport,.volume-icon{display:grid;place-items:center;background:transparent;color:rgba(240,239,250,.66)}
  .icon-button{width:27px;height:27px;border-radius:9px}
  .icon-button:hover,.mode-button:hover,.transport:hover,.volume-icon:hover{background:rgba(255,255,255,.09);color:#fff}
  svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
  .now-playing{display:flex;align-items:center;gap:12px;min-width:0;padding:13px;border:1px solid rgba(255,255,255,.085);border-radius:14px;background:linear-gradient(115deg,rgba(255,255,255,.075),rgba(255,255,255,.025))}
  .art-wrap{position:relative;width:58px;height:58px;flex:none;overflow:hidden;border-radius:11px;background:linear-gradient(145deg,#353342,#1d1b25);box-shadow:0 6px 16px rgba(0,0,0,.3)}
  .art{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0}
  .art.visible{opacity:1}
  .art-fallback{position:absolute;inset:0;display:grid;place-items:center;color:#c5b4ff;font-size:25px}
  .art-fallback.hidden{display:none}
  .track-meta{display:grid;gap:5px;min-width:0;flex:1}
  .track-title,.track-artist{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .track-title{font-size:13px;font-weight:700}
  .track-artist{color:rgba(238,237,247,.54);font-size:11px}
  .playing-indicator{display:flex;align-items:center;gap:2px;height:15px;opacity:.38}
  .playing-indicator i{width:2px;height:4px;border-radius:2px;background:#c4b1ff}
  .playing-indicator.active{opacity:1}
  .playing-indicator.active i{animation:bars .65s ease-in-out infinite alternate}
  .playing-indicator.active i:nth-child(2){height:11px;animation-delay:.15s}
  .playing-indicator.active i:nth-child(3){height:7px;animation-delay:.3s}
  @keyframes bars{to{height:14px}}
  .progress-row{display:grid;grid-template-columns:34px 1fr 38px;align-items:center;gap:9px;color:rgba(255,255,255,.47);font-size:9px;font-variant-numeric:tabular-nums}
  input[type=range]{height:4px;margin:0;border-radius:9px;appearance:none;background:linear-gradient(to right,#b9a2ff var(--volume-fill,0%),rgba(255,255,255,.15) var(--volume-fill,0%));outline:0}
  input[type=range]::-webkit-slider-thumb{width:11px;height:11px;border:2px solid #f4efff;border-radius:50%;appearance:none;background:#b9a2ff;box-shadow:0 0 0 3px rgba(185,162,255,.13)}
  .seek{--volume-fill:0%;cursor:pointer}
  .remaining{text-align:right}
  .controls{display:flex;align-items:center;justify-content:center;gap:16px;padding:2px 0}
  .mode-button,.transport{width:32px;height:32px;border-radius:10px}
  .mode-button svg,.transport svg{width:17px;height:17px}
  .mode-button.active{color:#c6b3ff;background:rgba(172,144,255,.14)}
  .play-button{display:grid;place-items:center;width:45px;height:45px;border:1px solid rgba(255,255,255,.22);border-radius:15px;background:linear-gradient(145deg,#e1d7ff,#a991ee);color:#201a30;box-shadow:0 6px 18px rgba(155,128,231,.28),inset 0 1px 0 rgba(255,255,255,.8)}
  .play-button svg{width:20px;height:20px}
  .play-button:hover{filter:brightness(1.08);transform:translateY(-1px)}
  .volume-row{display:flex;align-items:center;gap:10px;padding:9px 10px;border:1px solid rgba(255,255,255,.075);border-radius:12px;background:rgba(255,255,255,.035)}
  .volume-icon{width:22px;height:22px;border-radius:7px}
  .volume-icon svg{width:16px;height:16px}
  .volume{--volume-fill:82%;flex:1;cursor:pointer}
  .volume-value{width:34px;text-align:right;color:rgba(255,255,255,.56);font-size:10px;font-variant-numeric:tabular-nums}
  footer{margin-top:auto;padding-top:10px;border-top:1px solid rgba(255,255,255,.08)}
  .status{display:flex;align-items:center;gap:7px;color:rgba(255,255,255,.52);font-size:10px}
  .status i{width:6px;height:6px;border-radius:50%;background:#858794}
  .status.active i{background:#9be0b3;box-shadow:0 0 8px rgba(105,220,150,.7)}
  .open-button{display:flex;align-items:center;gap:7px;padding:8px 11px;border:1px solid rgba(255,255,255,.11);border-radius:10px;background:rgba(255,255,255,.065);font-size:10px;font-weight:650}
  .open-button:hover{background:rgba(255,255,255,.12)}
  .open-button svg{width:14px;height:14px}
`
document.head.append(style)
