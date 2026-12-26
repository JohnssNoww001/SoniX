// SoniX local music library: scans your folders, serves songs + cover art to the app.
// Works with plain file names out of the box; install "music-metadata" for real tags and embedded covers.
const { app, protocol, ipcMain, dialog } = require('electron')
const path = require('path')
const fs = require('fs')
const crypto = require('crypto')
const { Readable } = require('stream')

const AUDIO_EXT = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
}
const IMG_EXT = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }
const COVER_NAMES = ['cover', 'folder', 'front', 'album', 'albumart']
const CORS = { 'Access-Control-Allow-Origin': '*' }

let lib = { roots: [], tracks: [] }
let scanning = null
let mmPromise = null

function getMM() {
  if (!mmPromise) mmPromise = import('music-metadata').catch(() => null)
  return mmPromise
}

const libFile = () => path.join(app.getPath('userData'), 'sonix-library.json')

function loadLib() {
  try {
    const j = JSON.parse(fs.readFileSync(libFile(), 'utf8'))
    if (Array.isArray(j.roots) && Array.isArray(j.tracks)) lib = j
  } catch {}
}

function saveLib() {
  try {
    fs.writeFileSync(libFile(), JSON.stringify(lib))
  } catch (e) {
    console.error('Could not save library:', e)
  }
}

// Only files that live inside a folder you added can ever be served to the app
function insideRoots(p) {
  const rp = path.resolve(p)
  return lib.roots.some((r) => {
    const rel = path.relative(path.resolve(r), rp)
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel)
  })
}

function registerLibraryScheme() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'sonix-media',
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true, bypassCSP: true },
    },
  ])
}

async function serveAudio(filePath, request) {
  const type = AUDIO_EXT[path.extname(filePath).toLowerCase()]
  if (!type) return new Response('Unsupported', { status: 415, headers: CORS })
  const size = (await fs.promises.stat(filePath)).size
  const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', ...CORS }
  const range = request.headers.get('range')
  const m = range && /bytes=(\d*)-(\d*)/.exec(range)
  if (m) {
    let start
    let end
    if (m[1] === '' && m[2] !== '') {
      start = Math.max(0, size - parseInt(m[2], 10))
      end = size - 1
    } else {
      start = m[1] ? parseInt(m[1], 10) : 0
      end = m[2] ? Math.min(parseInt(m[2], 10), size - 1) : size - 1
    }
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } })
    }
    const stream = fs.createReadStream(filePath, { start, end })
    stream.on('error', () => {})
    return new Response(Readable.toWeb(stream), {
      status: 206,
      headers: { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) },
    })
  }
  const stream = fs.createReadStream(filePath)
  stream.on('error', () => {})
  return new Response(Readable.toWeb(stream), { status: 200, headers: { ...base, 'Content-Length': String(size) } })
}

const artCache = new Map()

async function findArt(filePath) {
  const mm = await getMM()
  if (mm) {
    try {
      const meta = await mm.parseFile(filePath, { duration: false })
      const pics = meta.common.picture
      const pic = mm.selectCover ? mm.selectCover(pics) : pics && pics[0]
      if (pic && pic.data && pic.data.length) return { data: Buffer.from(pic.data), type: pic.format || 'image/jpeg' }
    } catch {}
  }
  try {
    const dir = path.dirname(filePath)
    const files = await fs.promises.readdir(dir)
    const imgs = files.filter((f) => IMG_EXT[path.extname(f).toLowerCase()])
    const pick =
      imgs.find((f) => COVER_NAMES.includes(path.basename(f, path.extname(f)).toLowerCase())) || imgs[0]
    if (pick) {
      return { data: await fs.promises.readFile(path.join(dir, pick)), type: IMG_EXT[path.extname(pick).toLowerCase()] }
    }
  } catch {}
  return null
}

async function serveArt(filePath) {
  const hit = await getArtForPath(filePath)
  if (!hit) return new Response('No art', { status: 404, headers: CORS })
  return new Response(hit.data, {
    status: 200,
    headers: { 'Content-Type': hit.type, 'Cache-Control': 'max-age=86400', ...CORS },
  })
}

// Cover art lookup for paths inside the user's library (also used by the OBS overlay server)
async function getArtForPath(filePath) {
  if (!filePath || !insideRoots(filePath)) return null
  let hit = artCache.get(filePath)
  if (!hit) {
    hit = await findArt(filePath)
    if (hit) {
      artCache.set(filePath, hit)
      if (artCache.size > 150) artCache.delete(artCache.keys().next().value)
    }
  }
  return hit || null
}

async function walk(dir, out) {
  let entries
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === '$RECYCLE.BIN' || e.name === 'System Volume Information') continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) await walk(p, out)
    else if (AUDIO_EXT[path.extname(e.name).toLowerCase()]) out.push(p)
  }
}

function nameMeta(p) {
  const base = path
    .basename(p, path.extname(p))
    .replace(/^\d{1,3}\s*[-._)]\s*/, '')
    .trim()
  if (base.includes(' - ')) {
    const [a, ...rest] = base.split(' - ')
    return { artist: a.trim(), title: rest.join(' - ').trim() || base }
  }
  return { artist: 'Unknown Artist', title: base }
}

async function readTrack(p, mm, old) {
  let stat
  try {
    stat = await fs.promises.stat(p)
  } catch {
    return null
  }
  if (old && old.mtime === stat.mtimeMs && old.size === stat.size) return old
  const fb = nameMeta(p)
  let title = fb.title
  let artist = fb.artist
  let album = ''
  let dur = 0
  if (mm) {
    try {
      const meta = await mm.parseFile(p, { duration: true, skipCovers: true })
      title = (meta.common.title || '').trim() || title
      artist = (meta.common.artist || meta.common.albumartist || '').trim() || artist
      album = (meta.common.album || '').trim()
      dur = Math.round(meta.format.duration || 0)
    } catch {}
  }
  return {
    id: 'lib:' + crypto.createHash('sha1').update(p).digest('hex').slice(0, 12),
    path: p,
    title,
    artist,
    album,
    dur,
    mtime: stat.mtimeMs,
    size: stat.size,
  }
}

async function scan(win) {
  if (scanning) return scanning
  scanning = (async () => {
    const files = []
    for (const r of lib.roots) await walk(r, files)
    const mm = await getMM()
    const oldByPath = new Map(lib.tracks.map((t) => [t.path, t]))
    const tracks = []
    const total = files.length
    let done = 0
    const send = () => {
      if (win && !win.isDestroyed()) win.webContents.send('lib:progress', { done, total })
    }
    send()
    for (let i = 0; i < files.length; i += 8) {
      const chunk = files.slice(i, i + 8)
      const res = await Promise.all(chunk.map((p) => readTrack(p, mm, oldByPath.get(p))))
      for (const t of res) if (t) tracks.push(t)
      done += chunk.length
      send()
    }
    tracks.sort((a, b) => (a.artist + ' ' + a.title).localeCompare(b.artist + ' ' + b.title))
    lib.tracks = tracks
    saveLib()
  })().finally(() => {
    scanning = null
  })
  return scanning
}

function registerLibrary(getWin) {
  loadLib()

  protocol.handle('sonix-media', async (request) => {
    try {
      const u = new URL(request.url)
      const filePath = Buffer.from(decodeURIComponent(u.pathname.replace(/^\//, '')), 'base64url').toString('utf8')
      if (!insideRoots(filePath)) return new Response('Forbidden', { status: 403, headers: CORS })
      if (u.hostname === 'local') return await serveAudio(filePath, request)
      if (u.hostname === 'art') return await serveArt(filePath)
      return new Response('Not found', { status: 404, headers: CORS })
    } catch {
      return new Response('Error', { status: 500, headers: CORS })
    }
  })

  ipcMain.handle('lib:get', () => lib)

  ipcMain.handle('lib:pick', async () => {
    const win = getWin()
    const r = await dialog.showOpenDialog(win || undefined, {
      title: 'Choose the folder(s) that hold your music',
      properties: ['openDirectory', 'multiSelections'],
    })
    if (r.canceled || !r.filePaths.length) return lib
    for (const p of r.filePaths) {
      if (!lib.roots.some((x) => path.resolve(x).toLowerCase() === path.resolve(p).toLowerCase())) lib.roots.push(p)
    }
    saveLib()
    await scan(win)
    return lib
  })

  ipcMain.handle('lib:scan', async () => {
    await scan(getWin())
    return lib
  })

  ipcMain.handle('lib:removeRoot', (_e, root) => {
    lib.roots = lib.roots.filter((r) => r !== root)
    lib.tracks = lib.tracks.filter((t) => insideRoots(t.path))
    saveLib()
    return lib
  })

  ipcMain.handle('lib:findMissing', async () => {
    const missing = []
    for (const t of lib.tracks) {
      try {
        await fs.promises.access(t.path, fs.constants.R_OK)
      } catch {
        missing.push(t.id)
      }
    }
    return missing
  })

  ipcMain.handle('lib:removeTracks', (_e, ids) => {
    const drop = new Set(Array.isArray(ids) ? ids : [])
    lib.tracks = lib.tracks.filter((t) => !drop.has(t.id))
    saveLib()
    return lib
  })
}

module.exports = { registerLibraryScheme, registerLibrary, getArtForPath }
