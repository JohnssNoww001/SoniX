const { app, BrowserWindow, shell, ipcMain, session } = require('electron')
const path = require('path')
const fs = require('fs')
const http = require('http')
const https = require('https')
const url = require('url')
const { execFile } = require('child_process')
const ytSearch = require('yt-search')
const { registerLibraryScheme, registerLibrary, getArtForPath } = require('./library.cjs')
const { earlySetup, setupExtras } = require('./extras.cjs')
const { registerOverlay } = require('./overlay.cjs')
const { registerParty } = require('./party.cjs')

const APP_VERSION = '1.0.0'
const YTDLP_PATH = path.join(__dirname, 'yt-dlp.exe')
const DOWNLOADS_DIR = path.join(__dirname, '../downloads')

if (!fs.existsSync(DOWNLOADS_DIR)) {
  try {
    fs.mkdirSync(DOWNLOADS_DIR, { recursive: true })
  } catch (e) {
    console.error('Could not create downloads folder:', e)
  }
}

const streamCache = new Map()
const searchCache = new Map()
let downloadingYtDlp = null
let mainWin = null
earlySetup(() => mainWin)
let isMiniMode = false

async function getFolderStats(dir) {
  let bytes = 0
  let count = 0
  try {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true })
    for (const e of entries) {
      if (!e.isFile()) continue
      try {
        const st = await fs.promises.stat(path.join(dir, e.name))
        bytes += st.size
        count += 1
      } catch {}
    }
  } catch {}
  return { bytes, count }
}

async function getCacheInfo() {
  const downloads = await getFolderStats(DOWNLOADS_DIR)
  let appCacheBytes = 0
  try {
    appCacheBytes = await session.defaultSession.getCacheSize()
  } catch {}
  return {
    downloadsDir: DOWNLOADS_DIR,
    downloadsBytes: downloads.bytes,
    downloadsCount: downloads.count,
    appCacheBytes,
    streamCount: streamCache.size,
    searchCount: searchCache.size,
  }
}

const activeDownloads = new Map()
let activeUpdaterReq = null

function downloadUrlWithProgress(remoteUrl, destPath, onProgress, signal, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Canceled'))
    if (redirectsLeft <= 0) return reject(new Error('Too many redirects'))
    const client = remoteUrl.startsWith('https') ? https : http
    const headers = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    }
    const req = client.get(remoteUrl, { headers }, (res) => {
      if (
        (res.statusCode === 301 ||
          res.statusCode === 302 ||
          res.statusCode === 307 ||
          res.statusCode === 308) &&
        res.headers.location
      ) {
        res.resume()
        return resolve(
          downloadUrlWithProgress(res.headers.location, destPath, onProgress, signal, redirectsLeft - 1)
        )
      }
      if (res.statusCode !== 200 && res.statusCode !== 206) {
        res.resume()
        return reject(new Error(`HTTP ${res.statusCode}`))
      }
      const total = Number(res.headers['content-length']) || 0
      let got = 0
      const file = fs.createWriteStream(destPath)
      res.on('data', (chunk) => {
        got += chunk.length
        if (onProgress) onProgress(got, total)
      })
      res.pipe(file)
      file.on('finish', () => file.close(() => resolve(destPath)))
      file.on('error', (err) => {
        fs.unlink(destPath, () => {})
        reject(err)
      })
    })
    if (signal) {
      signal.addEventListener('abort', () => {
        req.destroy()
        fs.unlink(destPath, () => {})
        reject(new Error('Canceled'))
      }, { once: true })
    }
    req.on('error', reject)
  })
}

function registerPhase3Handlers() {
  ipcMain.handle('dl:start', async (e, job) => {
    const id = String(job?.id || Date.now())
    const format = ['m4a', 'mp3', 'opus'].includes(job?.format) ? job.format : 'm4a'
    const safeTitle = String(job?.title || job?.q || 'track')
      .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '')
      .trim()
      .slice(0, 80) || 'track'
    const fileName = `${safeTitle}.${format === 'opus' ? 'webm' : format}`
    const destPath = path.join(DOWNLOADS_DIR, fileName)
    const ctl = new AbortController()
    activeDownloads.set(id, ctl)
    try {
      const directUrl = await resolveDirectUrl({
        q: job?.q,
        vidId: job?.videoId,
        targetDur: 0,
        isVideo: false,
      })
      if (!directUrl) throw new Error('Could not resolve audio stream')
      await downloadUrlWithProgress(
        directUrl,
        destPath,
        (got, total) => {
          const pct = total > 0 ? Math.min(99, Math.round((got / total) * 100)) : 50
          if (!e.sender.isDestroyed()) e.sender.send('dl:progress', { id, progress: pct, got, total })
        },
        ctl.signal
      )
      return { ok: true, id, file: fileName, folder: DOWNLOADS_DIR }
    } catch (err) {
      return { ok: false, id, error: err?.message || String(err) }
    } finally {
      activeDownloads.delete(id)
    }
  })

  ipcMain.handle('dl:cancel', (_e, id) => {
    const ctl = activeDownloads.get(String(id))
    if (ctl) {
      ctl.abort()
      activeDownloads.delete(String(id))
      return true
    }
    return false
  })

  ipcMain.handle('updater:download', async (e, exeUrl, fileName) => {
    if (!exeUrl || !/^https:\/\//i.test(exeUrl)) return { ok: false, error: 'Invalid update URL' }
    const safe = String(fileName || 'SoniX-Setup.exe').replace(/[<>:"/\\|?*\x00-\x1F]+/g, '') || 'SoniX-Setup.exe'
    const dest = path.join(app.getPath('downloads'), safe)
    const ctl = new AbortController()
    activeUpdaterReq = ctl
    try {
      await downloadUrlWithProgress(
        exeUrl,
        dest,
        (got, total) => {
          const pct = total > 0 ? Math.min(100, Math.round((got / total) * 100)) : 50
          if (!e.sender.isDestroyed()) e.sender.send('updater:progress', { progress: pct, got, total })
        },
        ctl.signal
      )
      return { ok: true, filePath: dest }
    } catch (err) {
      return { ok: false, error: err?.message || String(err) }
    } finally {
      activeUpdaterReq = null
    }
  })

  ipcMain.handle('updater:install', (_e, filePath) => {
    if (!filePath || !fs.existsSync(filePath)) return false
    shell.openPath(filePath)
    return true
  })
}
function registerCacheHandlers() {
  ipcMain.handle('cache:info', () => getCacheInfo())
  ipcMain.handle('cache:clear', async (_e, mode) => {
    if (mode === 'stream' || mode === 'all') {
      streamCache.clear()
      searchCache.clear()
    }
    if (mode === 'art' || mode === 'all') {
      try {
        await session.defaultSession.clearCache()
      } catch {}
    }
    return getCacheInfo()
  })
  ipcMain.handle('cache:enforceCap', async (_e, capMb) => {
    const cap = Number(capMb) || 0
    if (cap > 0) {
      try {
        const bytes = await session.defaultSession.getCacheSize()
        if (bytes > cap * 1024 * 1024) {
          await session.defaultSession.clearCache()
        }
      } catch {}
    }
    return getCacheInfo()
  })
}

function ensureYtDlp() {
  if (fs.existsSync(YTDLP_PATH)) return Promise.resolve(YTDLP_PATH)
  if (downloadingYtDlp) return downloadingYtDlp

  console.log('Downloading standalone yt-dlp.exe (one-time setup)...')
  downloadingYtDlp = new Promise((resolve, reject) => {
    const download = (targetUrl) => {
      https.get(targetUrl, (res) => {
        if (res.statusCode === 301 || res.statusCode === 302) {
          return download(res.headers.location)
        }
        if (res.statusCode !== 200) {
          downloadingYtDlp = null
          return reject(new Error('Failed to download yt-dlp.exe'))
        }
        const file = fs.createWriteStream(YTDLP_PATH)
        res.pipe(file)
        file.on('finish', () => {
          file.close(() => {
            console.log('yt-dlp.exe saved to:', YTDLP_PATH)
            resolve(YTDLP_PATH)
          })
        })
      }).on('error', (err) => {
        downloadingYtDlp = null
        reject(err)
      })
    }
    download('https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe')
  })

  return downloadingYtDlp
}

function parseDurationStr(str) {
  if (!str) return 0
  const parts = String(str).trim().split(':').map(Number)
  if (parts.some(isNaN)) return 0
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  return 0
}

async function searchYouTubeMusicInnerTube(query, filterType = 'songs') {
  const params =
    filterType === 'songs' ? 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D' : undefined

  const body = {
    context: {
      client: {
        clientName: 'WEB_REMIX',
        clientVersion: '1.20260101.01.00',
        hl: 'en',
        gl: 'US',
      },
    },
    query,
  }
  if (params) body.params = params

  const res = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Origin: 'https://music.youtube.com',
      Referer: 'https://music.youtube.com/',
    },
    body: JSON.stringify(body),
  })

  if (!res.ok) return []
  const data = await res.json()
  const tracks = []

  function walk(node) {
    if (!node || typeof node !== 'object') return
    if (node.musicResponsiveListItemRenderer) {
      const item = node.musicResponsiveListItemRenderer
      const videoId =
        item.playlistItemData?.videoId ||
        item.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
          ?.playNavigationEndpoint?.watchEndpoint?.videoId ||
        item.doubleTapCommand?.watchEndpoint?.videoId

      if (videoId) {
        const cols = item.flexColumns || []
        const titleRuns =
          cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []
        const metaRuns =
          cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []

        const title = titleRuns.map((r) => r.text).join('').trim()
        const parts = metaRuns
          .map((r) => r.text)
          .join('')
          .split(' • ')
          .map((s) => s.trim())
          .filter(Boolean)

        let artist = parts[0] || 'YouTube Music'
        let album = parts[1] || title
        let durStr = parts[parts.length - 1] || ''

        if (
          parts[0] &&
          /^(song|video|single|ep|album)$/i.test(parts[0]) &&
          parts.length >= 2
        ) {
          artist = parts[1]
          album = parts[2] && !/^\d+:\d+$/.test(parts[2]) ? parts[2] : title
        }

        const dur = parseDurationStr(durStr) || 180
        const thumbs =
          item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || []
        let art = thumbs.length ? thumbs[thumbs.length - 1].url : ''
        if (art && art.includes('googleusercontent.com')) {
          art = art.replace(/=w\d+-h\d+.*$/, '=w544-h544-l90-rj')
        } else if (!art) {
          art = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
        }

        if (title) {
          tracks.push({
            id: `ytm-${videoId}`,
            videoId,
            title,
            artist,
            album,
            art,
            dur,
          })
        }
      }
    }
    for (const k of Object.keys(node)) {
      walk(node[k])
    }
  }

  walk(data)
  return tracks
}

async function getYouTubeMusicRadio(videoId) {
  if (!videoId) return []
  const body = {
    context: {
      client: {
        clientName: 'WEB_REMIX',
        clientVersion: '1.20260101.01.00',
        hl: 'en',
        gl: 'US',
      },
    },
    videoId,
    playlistId: `RDAMVM${videoId}`,
    isAudioOnly: true,
  }

  const res = await fetch('https://music.youtube.com/youtubei/v1/next?prettyPrint=false', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://music.youtube.com',
      Referer: 'https://music.youtube.com/',
    },
    body: JSON.stringify(body),
  })

  if (!res.ok) return []
  const data = await res.json()
  const tracks = []

  function walk(node) {
    if (!node || typeof node !== 'object') return
    if (node.playlistPanelVideoRenderer) {
      const r = node.playlistPanelVideoRenderer
      const vid = r.videoId
      if (vid && vid !== videoId) {
        const title = (r.title?.runs || []).map((x) => x.text).join('').trim()
        const artist = (r.longBylineText?.runs || r.shortBylineText?.runs || [])
          .map((x) => x.text)
          .join('')
          .split(' • ')[0]
          .trim()
        const durStr = (r.lengthText?.runs || []).map((x) => x.text).join('')
        const dur = parseDurationStr(durStr) || 190
        const thumbs = r.thumbnail?.thumbnails || []
        let art = thumbs.length ? thumbs[thumbs.length - 1].url : `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`
        if (art.includes('googleusercontent.com')) {
          art = art.replace(/=w\d+-h\d+.*$/, '=w544-h544-l90-rj')
        }
        if (title) {
          tracks.push({
            id: `ytm-${vid}`,
            videoId: vid,
            title,
            artist: artist || 'YouTube Music',
            album: 'Auto-Radio Mix',
            art,
            dur,
          })
        }
      }
    }
    for (const k of Object.keys(node)) walk(node[k])
  }

  walk(data)
  return tracks.slice(0, 20)
}

async function searchDeezer(query) {
  try {
    const res = await fetch(
      `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=15`
    )
    if (!res.ok) return []
    const j = await res.json()
    return (j.data || []).map((x) => ({
      id: `dz-${x.id}`,
      title: x.title || x.title_short || 'Unknown',
      artist: x.artist?.name || 'Unknown',
      album: x.album?.title || x.title || '',
      art: x.album?.cover_xl || x.album?.cover_big || x.album?.cover_medium || '',
      dur: Number(x.duration) || 180,
    }))
  } catch {
    return []
  }
}

function getYoutubeStreamUrl(videoUrl, isVideo) {
  return new Promise(async (resolve, reject) => {
    try {
      const exe = await ensureYtDlp()
      const formatArg = isVideo
        ? 'bestvideo[height<=720][ext=mp4]/best[height<=720][ext=mp4]/best'
        : 'bestaudio[ext=m4a]/bestaudio'

      execFile(
        exe,
        [
          '-g',
          '-f',
          formatArg,
          '--no-playlist',
          '--no-check-certificates',
          '--no-warnings',
          videoUrl,
        ],
        { windowsHide: true },
        (err, stdout) => {
          if (err) return reject(err)
          const streamUrl = String(stdout).trim().split(/\r?\n/)[0]
          resolve(streamUrl)
        }
      )
    } catch (e) {
      reject(e)
    }
  })
}

function proxyRemoteStream(remoteUrl, req, res, redirectsLeft = 4) {
  if (redirectsLeft <= 0) {
    res.writeHead(502)
    return res.end('Too many redirects')
  }
  const client = remoteUrl.startsWith('https') ? https : http
  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  }
  if (req.headers.range) {
    headers.Range = req.headers.range
  }

  const proxyReq = client.get(remoteUrl, { headers }, (proxyRes) => {
    if (
      (proxyRes.statusCode === 301 ||
        proxyRes.statusCode === 302 ||
        proxyRes.statusCode === 307 ||
        proxyRes.statusCode === 308) &&
      proxyRes.headers.location
    ) {
      proxyRes.resume()
      return proxyRemoteStream(proxyRes.headers.location, req, res, redirectsLeft - 1)
    }

    const outHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Range',
      'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
      'Accept-Ranges': proxyRes.headers['accept-ranges'] || 'bytes',
      'Content-Type': proxyRes.headers['content-type'] || 'audio/mp4',
    }
    if (proxyRes.headers['content-length']) {
      outHeaders['Content-Length'] = proxyRes.headers['content-length']
    }
    if (proxyRes.headers['content-range']) {
      outHeaders['Content-Range'] = proxyRes.headers['content-range']
    }

    res.writeHead(proxyRes.statusCode || 200, outHeaders)
    proxyRes.pipe(res)
  })

  proxyReq.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(500)
      res.end('Stream proxy error')
    }
  })

  req.on('close', () => {
    proxyReq.destroy()
  })
}

// Fast direct stream-to-file saver for offline downloads
function downloadUrlToFile(remoteUrl, destPath, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    if (redirectsLeft <= 0) return reject(new Error('Too many redirects'))
    const client = remoteUrl.startsWith('https') ? https : http
    const headers = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    }

    client
      .get(remoteUrl, { headers }, (res) => {
        if (
          (res.statusCode === 301 ||
            res.statusCode === 302 ||
            res.statusCode === 307 ||
            res.statusCode === 308) &&
          res.headers.location
        ) {
          res.resume()
          return resolve(
            downloadUrlToFile(res.headers.location, destPath, redirectsLeft - 1)
          )
        }
        if (res.statusCode !== 200 && res.statusCode !== 206) {
          res.resume()
          return reject(new Error(`HTTP ${res.statusCode}`))
        }
        const file = fs.createWriteStream(destPath)
        res.pipe(file)
        file.on('finish', () => file.close(() => resolve(destPath)))
        file.on('error', (err) => {
          fs.unlink(destPath, () => {})
          reject(err)
        })
      })
      .on('error', reject)
  })
}

async function resolveDirectUrl({ q, vidId, targetDur, isVideo }) {
  const cacheKey = `${isVideo ? 'vid' : 'aud'}|${vidId || q}|${targetDur}`
  let directUrl = streamCache.get(cacheKey)

  if (!directUrl) {
    let chosenUrl = ''

    if (vidId && !isVideo) {
      chosenUrl = `https://www.youtube.com/watch?v=${vidId}`
    } else if (!isVideo && q) {
      const ytmHits = await searchYouTubeMusicInnerTube(q, 'songs').catch(() => [])
      if (ytmHits.length > 0 && ytmHits[0].videoId) {
        chosenUrl = `https://www.youtube.com/watch?v=${ytmHits[0].videoId}`
      }
    }

    if (!chosenUrl) {
      const searchQuery = isVideo
        ? `${q || vidId} official music video`
        : `${q} official audio`
      const searchRes = await ytSearch(searchQuery)
      const rawVideos = searchRes && searchRes.videos ? searchRes.videos : []
      if (!rawVideos.length) throw new Error('No video found')
      chosenUrl = rawVideos[0].url
    }

    directUrl = await getYoutubeStreamUrl(chosenUrl, isVideo)
    if (directUrl) {
      streamCache.set(cacheKey, directUrl)
    }
  }
  return directUrl
}

function startLocalAudioServer() {
  ensureYtDlp().catch((e) => console.error('yt-dlp init error:', e))

  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      return res.end()
    }

    const parsed = url.parse(req.url, true)

    if (parsed.pathname === '/search' || parsed.pathname === '/ytsearch') {
      const q = (parsed.query.q || '').trim()
      if (!q) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify([]))
      }

      const cached = searchCache.get(q.toLowerCase())
      if (cached) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify(cached))
      }

      try {
        const [ytmSongs, ytmAll, dzTracks] = await Promise.all([
          searchYouTubeMusicInnerTube(q, 'songs').catch(() => []),
          searchYouTubeMusicInnerTube(q, 'all').catch(() => []),
          searchDeezer(q).catch(() => []),
        ])

        const combined = [...ytmSongs, ...ytmAll]
        for (const t of combined) {
          const dzMatch = dzTracks.find(
            (d) =>
              d.title.toLowerCase() === t.title.toLowerCase() &&
              d.artist.toLowerCase().includes(t.artist.toLowerCase().split(',')[0])
          )
          if (dzMatch && dzMatch.art) {
            t.art = dzMatch.art
          }
        }

        const finalResults = []
        const seenVid = new Set()
        const seenKey = new Set()

        for (const item of [...combined, ...dzTracks]) {
          if (item.videoId && seenVid.has(item.videoId)) continue
          const key = `${item.title.toLowerCase().trim()}|${item.artist.toLowerCase().trim()}`
          if (seenKey.has(key)) continue
          if (item.videoId) seenVid.add(item.videoId)
          seenKey.add(key)
          finalResults.push(item)
          if (finalResults.length >= 45) break
        }

        if (finalResults.length > 0) {
          searchCache.set(q.toLowerCase(), finalResults)
        }

        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify(finalResults))
      } catch {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify([]))
      }
    }

    if (parsed.pathname === '/suggest') {
      const q = (parsed.query.q || '').trim()
      if (!q) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify([]))
      }
      try {
        const ytmQuick = await searchYouTubeMusicInnerTube(q, 'songs')
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify(ytmQuick.slice(0, 8)))
      } catch {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify([]))
      }
    }

    if (parsed.pathname === '/radio') {
      let vidId = parsed.query.id
      const q = parsed.query.q
      try {
        if (!vidId && q) {
          const hits = await searchYouTubeMusicInnerTube(q, 'songs').catch(() => [])
          if (hits[0]?.videoId) vidId = hits[0].videoId
        }
        const radioTracks = await getYouTubeMusicRadio(vidId)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify(radioTracks))
      } catch {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify([]))
      }
    }

    if (parsed.pathname === '/yt') {
      const q = parsed.query.q
      const vidId = parsed.query.id
      const targetDur = Number(parsed.query.dur) || 0
      const isVideo = parsed.query.type === 'video'

      if (!q && !vidId) {
        res.writeHead(400)
        return res.end('Missing query')
      }

      try {
        const directUrl = await resolveDirectUrl({ q, vidId, targetDur, isVideo })
        if (!directUrl) {
          res.writeHead(500)
          return res.end('Could not extract stream')
        }
        if (!isVideo) {
          return proxyRemoteStream(directUrl, req, res)
        } else {
          res.writeHead(302, { Location: directUrl })
          return res.end()
        }
      } catch (err) {
        console.error('YT Stream Error:', err)
        res.writeHead(500)
        return res.end('Stream error')
      }
    }

    // RELIABLE 1-CLICK OFFLINE DOWNLOADER (Uses cached direct stream URL first!)
    if (parsed.pathname === '/download') {
      const q = parsed.query.q
      const vidId = parsed.query.id
      const safeTitle = String(parsed.query.title || q || 'track')
        .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '')
        .trim()
        .slice(0, 80) || 'track'

      const fileName = `${safeTitle}.m4a`
      const destPath = path.join(DOWNLOADS_DIR, fileName)

      try {
        const directUrl = await resolveDirectUrl({
          q,
          vidId,
          targetDur: 0,
          isVideo: false,
        })
        if (!directUrl) throw new Error('Could not resolve audio stream')

        await downloadUrlToFile(directUrl, destPath)

        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(
          JSON.stringify({
            ok: true,
            folder: DOWNLOADS_DIR,
            file: fileName,
          })
        )
      } catch (e) {
        console.error('Download error:', e)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(
          JSON.stringify({
            ok: false,
            error: e.message || String(e),
          })
        )
      }
    }

    if (parsed.pathname === '/window') {
      const action = parsed.query.action
      if (mainWin) {
        if (action === 'min') mainWin.minimize()
        if (action === 'max') {
          mainWin.isMaximized() ? mainWin.unmaximize() : mainWin.maximize()
        }
        if (action === 'close') mainWin.close()
        if (action === 'mini') {
          isMiniMode = !isMiniMode
          if (isMiniMode) {
            if (mainWin.isMaximized()) mainWin.unmaximize()
            mainWin.setSize(360, 410)
            mainWin.setAlwaysOnTop(true, 'floating')
          } else {
            mainWin.setAlwaysOnTop(false)
            mainWin.maximize()
          }
        }
      }
      if (action === 'open-downloads') {
        shell.openPath(DOWNLOADS_DIR)
      }
      if (action === 'clear-cache') {
        streamCache.clear()
        searchCache.clear()
      }
      if (action === 'open-url' && parsed.query.url) {
        shell.openExternal(String(parsed.query.url))
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(
        JSON.stringify({
          ok: true,
          isMiniMode,
          version: APP_VERSION,
          downloadsDir: DOWNLOADS_DIR,
          cacheCount: streamCache.size + searchCache.size,
        })
      )
    }

    res.writeHead(404)
    res.end('Not found')
  })

  server.listen(45678, '127.0.0.1', () => {
    console.log('SoniX Engine ready on http://127.0.0.1:45678')
  })
}

function createWindow() {
  // Started by Windows at login with "--hidden": load everything (tray, hotkeys, playback) but stay in the tray
  const startHidden = process.argv.includes('--hidden')
  mainWin = new BrowserWindow({
    width: 1280,
    height: 800,
    frame: false,
    show: !startHidden,
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })

  if (!startHidden) mainWin.maximize()

  mainWin.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F11' && input.type === 'keyDown') {
      mainWin.setFullScreen(!mainWin.isFullScreen())
      event.preventDefault()
    }
  })

  if (process.env.VITE_DEV) {
    mainWin.loadURL('http://localhost:5173')
  } else {
    mainWin.loadFile(path.join(__dirname, '../dist/index.html'))
  }
}

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
registerLibraryScheme()

app.whenReady().then(() => {
  registerLibrary(() => mainWin)
  registerCacheHandlers()
  registerPhase3Handlers()
  registerParty()
  startLocalAudioServer()
  createWindow()
  setupExtras(mainWin)
  registerOverlay(getArtForPath)
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})