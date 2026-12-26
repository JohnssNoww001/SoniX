// SoniX extras: tray icon, song-change notifications, Discord status, lyric-card saving.
const { app, BrowserWindow, Tray, Menu, Notification, nativeImage, ipcMain, net, dialog, globalShortcut, screen } = require('electron')
const path = require('path')
const fs = require('fs')
const nodeNet = require('net')
const crypto = require('crypto')

const APP_ID = 'com.me.sonix'

// ───────────────────────── Single instance (installed app only) ─────────────────────────
function earlySetup(getWin) {
  if (!app.isPackaged) return true
  if (!app.requestSingleInstanceLock()) {
    app.exit(0)
    return false
  }
  app.on('second-instance', () => {
    const w = getWin()
    if (!w) return
    if (w.isMinimized()) w.restore()
    w.show()
    w.focus()
  })
  return true
}

// ───────────────────────── Discord Rich Presence (local IPC, no extra packages) ─────────────────────────
function pipePath(i) {
  if (process.env.SONIX_DISCORD_IPC_DIR) return path.join(process.env.SONIX_DISCORD_IPC_DIR, `discord-ipc-${i}`)
  if (process.platform === 'win32') return `\\\\?\\pipe\\discord-ipc-${i}`
  const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || process.env.TEMP || '/tmp'
  return path.join(base, `discord-ipc-${i}`)
}

function encodeFrame(op, data) {
  const body = Buffer.from(JSON.stringify(data), 'utf8')
  const buf = Buffer.alloc(8 + body.length)
  buf.writeInt32LE(op, 0)
  buf.writeInt32LE(body.length, 4)
  body.copy(buf, 8)
  return buf
}

class DiscordPresence {
  constructor() {
    this.clientId = ''
    this.sock = null
    this.ready = false
    this.connecting = false
    this.buffer = Buffer.alloc(0)
    this.activity = null // latest activity we want shown (or null to clear)
    this.dirty = false
    this.retryTimer = null
    this.sendTimer = null
    this.lastSent = 0
  }

  setClient(id) {
    id = String(id || '').trim()
    if (id === this.clientId) return
    this.clientId = id
    this.teardown()
    if (id) this.connect()
  }

  teardown() {
    clearTimeout(this.retryTimer)
    clearTimeout(this.sendTimer)
    this.retryTimer = null
    this.sendTimer = null
    this.ready = false
    this.connecting = false
    this.buffer = Buffer.alloc(0)
    if (this.sock) {
      this.sock.removeAllListeners()
      this.sock.on('error', () => {})
      this.sock.destroy()
      this.sock = null
    }
  }

  connect(i = 0) {
    if (!this.clientId || this.connecting || this.ready) return
    if (i > 9) {
      this.retryLater()
      return
    }
    this.connecting = true
    const sock = nodeNet.createConnection(pipePath(i))
    let opened = false
    sock.once('connect', () => {
      opened = true
      this.sock = sock
      this.buffer = Buffer.alloc(0)
      sock.write(encodeFrame(0, { v: 1, client_id: this.clientId }))
    })
    sock.on('data', (d) => this.onData(d))
    sock.on('error', () => {
      sock.destroy()
      if (!opened) {
        this.connecting = false
        this.connect(i + 1)
      }
    })
    sock.on('close', () => {
      if (!opened) return
      const wasCurrent = this.sock === sock
      if (wasCurrent) {
        this.sock = null
        this.ready = false
        this.connecting = false
        this.retryLater()
      }
    })
  }

  retryLater() {
    this.connecting = false
    if (!this.clientId || this.retryTimer) return
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      this.connect(0)
    }, 15000)
  }

  onData(d) {
    this.buffer = Buffer.concat([this.buffer, d])
    while (this.buffer.length >= 8) {
      const op = this.buffer.readInt32LE(0)
      const len = this.buffer.readInt32LE(4)
      if (this.buffer.length < 8 + len) break
      let msg = null
      try {
        msg = JSON.parse(this.buffer.slice(8, 8 + len).toString('utf8'))
      } catch {}
      this.buffer = this.buffer.slice(8 + len)
      if (op === 3 && this.sock) this.sock.write(encodeFrame(4, msg || {}))
      else if (op === 2) this.teardownSoft()
      else if (op === 1 && msg && msg.evt === 'READY') {
        this.ready = true
        this.connecting = false
        this.dirty = true
        this.flush()
      }
    }
  }

  teardownSoft() {
    if (this.sock) this.sock.destroy()
  }

  // Discord allows only a few presence updates every 20s, so keep them at least 4s apart
  setActivity(activity) {
    this.activity = activity
    this.dirty = true
    this.flush()
  }

  flush() {
    if (!this.ready || !this.sock || !this.dirty) return
    const wait = this.lastSent + 4000 - Date.now()
    if (wait > 0) {
      if (!this.sendTimer) {
        this.sendTimer = setTimeout(() => {
          this.sendTimer = null
          this.flush()
        }, wait)
      }
      return
    }
    this.dirty = false
    this.lastSent = Date.now()
    const args = { pid: process.pid }
    if (this.activity) args.activity = this.activity
    try {
      this.sock.write(encodeFrame(1, { cmd: 'SET_ACTIVITY', args, nonce: crypto.randomUUID() }))
    } catch {}
  }
}

function buildActivity(a) {
  if (!a) return null
  const pad = (s) => {
    s = String(s || '').trim()
    return (s.length < 2 ? s + '  ' : s).slice(0, 128)
  }
  const act = {
    type: 2, // "Listening to"
    details: pad(a.title),
    state: pad(a.artist ? `by ${a.artist}` : 'SoniX'),
    instance: false,
  }
  if (a.playing && a.duration > 0) {
    const start = Math.floor(Date.now() / 1000 - (a.position || 0))
    act.timestamps = { start, end: Math.floor(start + a.duration) }
  } else if (a.playing) {
    act.timestamps = { start: Math.floor(Date.now() / 1000 - (a.position || 0)) }
  } else {
    act.state = pad('Paused')
  }
  if (a.art && /^https?:\/\//i.test(a.art) && a.art.length < 256) {
    act.assets = { large_image: a.art, large_text: pad(a.album || a.title) }
  }
  return act
}

// ───────────────────────── Tray, notifications, close-to-tray, lyric cards ─────────────────────────
function loadIcon() {
  for (const p of [path.join(__dirname, 'icon.png'), path.join(__dirname, '..', 'build', 'icon.png')]) {
    try {
      const img = nativeImage.createFromBuffer(fs.readFileSync(p))
      if (!img.isEmpty()) return img
    } catch {}
  }
  return nativeImage.createEmpty()
}

// ───────────────────────── Windows taskbar thumbnail icons (16x16 BGRA raw bitmaps) ─────────────────────────
function makeThumbarIcon(kind) {
  const size = 16
  const buf = Buffer.alloc(size * size * 4, 0)
  const setPx = (x, y, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return
    const i = (y * size + x) * 4
    // Electron createFromBitmap uses BGRA byte order on Windows
    buf[i] = 255
    buf[i + 1] = 255
    buf[i + 2] = 255
    buf[i + 3] = Math.max(buf[i + 3], a)
  }
  const rect = (x0, y0, x1, y1) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) setPx(x, y, 255)
    }
  }
  const triRight = (xStart, xEnd, yMid) => {
    const w = xEnd - xStart
    for (let dx = 0; dx <= w; dx++) {
      const half = Math.round(((w - dx) / w) * 5)
      for (let y = yMid - half; y <= yMid + half; y++) setPx(xStart + dx, y, 255)
    }
  }
  const triLeft = (xStart, xEnd, yMid) => {
    const w = xEnd - xStart
    for (let dx = 0; dx <= w; dx++) {
      const half = Math.round((dx / w) * 5)
      for (let y = yMid - half; y <= yMid + half; y++) setPx(xStart + dx, y, 255)
    }
  }

  if (kind === 'prev') {
    rect(3, 3, 4, 12)
    triLeft(5, 12, 7)
  } else if (kind === 'next') {
    triRight(3, 10, 7)
    rect(11, 3, 12, 12)
  } else if (kind === 'play') {
    triRight(4, 12, 7)
  } else if (kind === 'pause') {
    rect(4, 3, 6, 12)
    rect(9, 3, 11, 12)
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size })
}

function setupExtras(win) {
  app.setAppUserModelId(APP_ID)

  const opts = { closeToTray: true, notify: true }
  let quitting = false
  let tray = null
  let trayWindow = null
  let balloonShown = false
  let lastNotified = ''
  let isPlaying = false
  let trayState = {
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
  const appIcon = loadIcon()
  const discord = new DiscordPresence()

  const hideTrayMenu = () => {
    if (trayWindow && !trayWindow.isDestroyed()) trayWindow.hide()
  }

  const showWin = () => {
    if (!win || win.isDestroyed()) return
    hideTrayMenu()
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }

  const getTrayMenuBounds = () => {
    const trayBounds = tray.getBounds()
    const display = screen.getDisplayNearestPoint({
      x: trayBounds.x + Math.round(trayBounds.width / 2),
      y: trayBounds.y + Math.round(trayBounds.height / 2),
    })
    const area = display.workArea
    const width = Math.max(1, Math.min(368, area.width - 16))
    const height = Math.max(1, Math.min(390, area.height - 16))
    const x = Math.max(
      area.x + 8,
      Math.min(area.x + area.width - width - 8, trayBounds.x + trayBounds.width - width)
    )
    const trayIsBelowCenter = trayBounds.y + trayBounds.height / 2 > area.y + area.height / 2
    const preferredY = trayIsBelowCenter
      ? trayBounds.y - height - 8
      : trayBounds.y + trayBounds.height + 8
    const y = Math.max(area.y + 8, Math.min(area.y + area.height - height - 8, preferredY))
    return { x: Math.round(x), y: Math.round(y), width, height }
  }

  const showTrayMenu = () => {
    if (!tray || !win || win.isDestroyed()) return
    if (trayWindow && !trayWindow.isDestroyed() && trayWindow.isVisible()) {
      hideTrayMenu()
      return
    }

    if (!trayWindow || trayWindow.isDestroyed()) {
      trayWindow = new BrowserWindow({
        width: 368,
        height: 390,
        show: false,
        frame: false,
        transparent: false,
        resizable: false,
        maximizable: false,
        minimizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        backgroundColor: '#11131a',
        title: 'SoniX Player',
        webPreferences: {
          preload: path.join(__dirname, 'preload.cjs'),
          contextIsolation: true,
          nodeIntegration: false,
        },
      })
      trayWindow.on('blur', hideTrayMenu)
      trayWindow.on('closed', () => {
        trayWindow = null
      })
      trayWindow.on('close', (event) => {
        if (!quitting) {
          event.preventDefault()
          hideTrayMenu()
        }
      })
      trayWindow.webContents.on('did-finish-load', () => {
        if (trayWindow && !trayWindow.isDestroyed()) {
          trayWindow.webContents.send('tray:state', trayState)
        }
      })
      const createdTrayWindow = trayWindow
      createdTrayWindow
        .loadFile(path.join(__dirname, '..', 'dist', 'tray.html'))
        .catch((error) => {
          console.error('Could not load the tray player menu:', error)
          if (trayWindow === createdTrayWindow && !createdTrayWindow.isDestroyed()) {
            createdTrayWindow.destroy()
          }
        })
    }

    trayWindow.setBounds(getTrayMenuBounds())
    trayWindow.show()
    trayWindow.focus()
  }

  const cmd = (c) => {
    if (win && !win.isDestroyed()) win.webContents.send('media:cmd', c)
  }

  // Windows taskbar thumbnail toolbar (Prev / Play-Pause / Next)
  const thumbarIcons =
    process.platform === 'win32'
      ? {
          prev: makeThumbarIcon('prev'),
          play: makeThumbarIcon('play'),
          pause: makeThumbarIcon('pause'),
          next: makeThumbarIcon('next'),
        }
      : null
  const updateThumbar = () => {
    if (process.platform !== 'win32' || !thumbarIcons || !win || win.isDestroyed()) return
    try {
      win.setThumbarButtons([
        { tooltip: 'Previous', icon: thumbarIcons.prev, click: () => cmd('prev') },
        {
          tooltip: isPlaying ? 'Pause' : 'Play',
          icon: isPlaying ? thumbarIcons.pause : thumbarIcons.play,
          click: () => cmd('toggle'),
        },
        { tooltip: 'Next', icon: thumbarIcons.next, click: () => cmd('next') },
      ])
    } catch {}
  }
  win.on('show', updateThumbar)
  win.on('restore', updateThumbar)
  win.webContents.on('did-finish-load', updateThumbar)
  updateThumbar()

  // Tray icon
  if (!appIcon.isEmpty()) {
    try {
      tray = new Tray(appIcon.resize({ width: 24, height: 24, quality: 'best' }))
      tray.setToolTip('SoniX')
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: 'Open SoniX', click: showWin },
          { label: 'Open player menu', click: showTrayMenu },
          { type: 'separator' },
          {
            label: 'Quit SoniX',
            click: () => {
              quitting = true
              app.quit()
            },
          },
        ])
      )
      tray.on('click', showTrayMenu)
    } catch (e) {
      console.error('Tray failed:', e)
    }
  }

  app.on('before-quit', () => {
    quitting = true
    discord.setActivity(null)
    discord.teardown()
  })

  // Close button hides to the tray (installed app only, so dev restarts always really quit)
  win.on('close', (e) => {
    if (quitting || !app.isPackaged || !opts.closeToTray || !tray) return
    e.preventDefault()
    win.hide()
    if (!balloonShown && process.platform === 'win32' && tray) {
      balloonShown = true
      try {
        tray.displayBalloon({
          title: 'SoniX is still running',
          content: 'Music keeps playing. Right-click the tray icon to quit.',
          iconType: 'info',
        })
      } catch {}
    }
  })

  ipcMain.on('extras:options', (_e, o) => {
    if (!o) return
    opts.closeToTray = !!o.closeToTray
    opts.notify = !!o.notify
  })
  ipcMain.handle('tray:get-state', (event) => {
    if (!trayWindow || event.sender !== trayWindow.webContents) {
      throw new Error('Tray state requested from an untrusted window.')
    }
    return trayState
  })
  ipcMain.on('tray:publish-state', (event, state) => {
    if (event.sender !== win.webContents || !state || typeof state !== 'object') return
    trayState = state
    if (trayWindow && !trayWindow.isDestroyed() && trayWindow.isVisible()) {
      trayWindow.webContents.send('tray:state', trayState)
    }
  })
  ipcMain.on('tray:command', (event, command) => {
    if (!trayWindow || event.sender !== trayWindow.webContents || !win || win.isDestroyed()) return
    if (!command || !['toggle', 'next', 'prev', 'shuffle', 'repeat', 'mute', 'seek', 'volume'].includes(command.action)) return
    if (['seek', 'volume'].includes(command.action) && !Number.isFinite(command.value)) return
    win.webContents.send('tray:command', command)
  })
  ipcMain.on('tray:close', (event) => {
    if (trayWindow && event.sender === trayWindow.webContents) hideTrayMenu()
  })
  ipcMain.on('tray:show-main', (event) => {
    if (trayWindow && event.sender === trayWindow.webContents) showWin()
    else if (event.sender === win.webContents) showWin()
  })

  ipcMain.on('extras:playing', (_e, playing) => {
    isPlaying = !!playing
    updateThumbar()
  })

  ipcMain.on('extras:track', async (_e, info) => {
    if (!info || !info.title) return
    if (tray) tray.setToolTip(`${info.title}${info.artist ? ' — ' + info.artist : ''}`.slice(0, 120))
    const away = !win.isVisible() || win.isMinimized() || !win.isFocused()
    const key = `${info.title}|${info.artist}`
    if (!opts.notify || !away || key === lastNotified || !Notification.isSupported()) return
    lastNotified = key
    let icon = null
    if (/^https?:\/\//i.test(info.art || '')) {
      try {
        const ctl = new AbortController()
        const t = setTimeout(() => ctl.abort(), 4000)
        const r = await net.fetch(info.art, { signal: ctl.signal })
        clearTimeout(t)
        if (r.ok) icon = nativeImage.createFromBuffer(Buffer.from(await r.arrayBuffer()))
      } catch {}
    }
    if (!icon || icon.isEmpty()) icon = appIcon
    const n = new Notification({ title: info.title, body: info.artist || '', icon, silent: true })
    n.on('click', showWin)
    n.show()
  })

  ipcMain.on('discord:connect', (_e, clientId) => discord.setClient(clientId))
  ipcMain.on('discord:activity', (_e, a) => discord.setActivity(buildActivity(a)))

  // Lyric cards go to Pictures\SoniX Lyric Cards
  ipcMain.handle('card:save', async (_e, bytes, name) => {
    const dir = path.join(app.getPath('pictures'), 'SoniX Lyric Cards')
    await fs.promises.mkdir(dir, { recursive: true })
    const safe = String(name || 'lyric-card.png').replace(/[\\/:*?"<>|]/g, '').slice(0, 120) || 'lyric-card.png'
    const file = path.join(dir, safe.endsWith('.png') ? safe : safe + '.png')
    await fs.promises.writeFile(file, Buffer.from(bytes))
    return file
  })

  // ───────────────────────── Start with Windows (installed app only) ─────────────────────────
  ipcMain.handle('system:login:get', () => {
    if (!app.isPackaged) return { supported: false, enabled: false }
    try {
      const s = app.getLoginItemSettings({ path: process.execPath, args: ['--hidden'] })
      return { supported: true, enabled: !!s.openAtLogin }
    } catch {
      return { supported: true, enabled: false }
    }
  })

  ipcMain.handle('system:login:set', (_e, enabled) => {
    if (!app.isPackaged) {
      return { ok: false, supported: false, enabled: false, error: 'Start with Windows is available in the installed app only.' }
    }
    try {
      app.setLoginItemSettings({ openAtLogin: !!enabled, path: process.execPath, args: ['--hidden'] })
      const s = app.getLoginItemSettings({ path: process.execPath, args: ['--hidden'] })
      return { ok: true, supported: true, enabled: !!s.openAtLogin }
    } catch (e) {
      return { ok: false, supported: true, enabled: false, error: (e && e.message) || String(e) }
    }
  })

  // ───────────────────────── Global hotkeys ─────────────────────────
  // Ctrl+Alt+Space = play/pause, Ctrl+Alt+Left/Right = prev/next, Ctrl+Alt+Up/Down = volume
  const hotkeyDefs = [
    { accel: 'Control+Alt+Space', cmd: 'toggle', label: 'Ctrl+Alt+Space' },
    { accel: 'Control+Alt+Right', cmd: 'next', label: 'Ctrl+Alt+Right' },
    { accel: 'Control+Alt+Left', cmd: 'prev', label: 'Ctrl+Alt+Left' },
    { accel: 'Control+Alt+Up', cmd: 'volup', label: 'Ctrl+Alt+Up' },
    { accel: 'Control+Alt+Down', cmd: 'voldown', label: 'Ctrl+Alt+Down' },
  ]
  let activeHotkeys = []
  const unregisterHotkeys = () => {
    for (const accel of activeHotkeys) {
      try { globalShortcut.unregister(accel) } catch {}
    }
    activeHotkeys = []
  }
  ipcMain.handle('hotkeys:set', (_e, enabled) => {
    unregisterHotkeys()
    if (!enabled) return { ok: true, enabled: false, failed: [] }
    const failed = []
    for (const h of hotkeyDefs) {
      let ok = false
      try {
        ok = globalShortcut.register(h.accel, () => cmd(h.cmd))
      } catch {
        ok = false
      }
      if (ok) activeHotkeys.push(h.accel)
      else failed.push(h.label)
    }
    return { ok: failed.length === 0, enabled: true, failed }
  })
  app.on('will-quit', () => {
    unregisterHotkeys()
  })

  // ───────────────────────── Backup / restore (all ibaila-* keys) ─────────────────────────
  ipcMain.handle('backup:export', async (_e, content, defaultName) => {
    try {
      const safe = String(defaultName || 'sonix-backup.json').replace(/[\\/:*?"<>|]/g, '').slice(0, 120) || 'sonix-backup.json'
      const r = await dialog.showSaveDialog(win, {
        title: 'Export SoniX backup',
        defaultPath: path.join(app.getPath('documents'), safe),
        filters: [{ name: 'SoniX Backup', extensions: ['json'] }],
      })
      if (r.canceled || !r.filePath) return { ok: false, canceled: true }
      await fs.promises.writeFile(r.filePath, String(content ?? ''), 'utf8')
      return { ok: true, filePath: r.filePath }
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) }
    }
  })

  ipcMain.handle('backup:import', async () => {
    try {
      const r = await dialog.showOpenDialog(win, {
        title: 'Import SoniX backup',
        properties: ['openFile'],
        filters: [{ name: 'SoniX Backup', extensions: ['json'] }],
      })
      if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true }
      const content = await fs.promises.readFile(r.filePaths[0], 'utf8')
      return { ok: true, filePath: r.filePaths[0], content }
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) }
    }
  })

  // ───────────────────────── Playlist import / export (.m3u, .m3u8, .pls) ─────────────────────────
  ipcMain.handle('playlist:saveFile', async (_e, content, defaultName) => {
    try {
      const safe = String(defaultName || 'playlist.m3u8').replace(/[\\/:*?"<>|]/g, '').slice(0, 120) || 'playlist.m3u8'
      const r = await dialog.showSaveDialog(win, {
        title: 'Export playlist',
        defaultPath: path.join(app.getPath('music'), safe),
        filters: [{ name: 'M3U8 Playlist', extensions: ['m3u8', 'm3u'] }],
      })
      if (r.canceled || !r.filePath) return { ok: false, canceled: true }
      await fs.promises.writeFile(r.filePath, String(content ?? ''), 'utf8')
      return { ok: true, filePath: r.filePath }
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) }
    }
  })

  ipcMain.handle('playlist:openFile', async () => {
    try {
      const r = await dialog.showOpenDialog(win, {
        title: 'Import playlist (.m3u, .m3u8, .pls)',
        properties: ['openFile'],
        filters: [{ name: 'Playlists', extensions: ['m3u', 'm3u8', 'pls'] }],
      })
      if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true }
      const content = await fs.promises.readFile(r.filePaths[0], 'utf8')
      return { ok: true, filePath: r.filePaths[0], content }
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) }
    }
  })
}

module.exports = { earlySetup, setupExtras, DiscordPresence, buildActivity, encodeFrame }
