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
const { registerLastFm } = require('./lastfm.cjs')

const APP_VERSION = '1.1.1'
const USER_DATA_DIR = app.getPath('userData')
const YTDLP_PATH = path.join(USER_DATA_DIR, 'bin', 'yt-dlp.exe')
const DOWNLOADS_DIR = path.join(USER_DATA_DIR, 'Downloads')

const streamCache = new Map()
const searchCache = new Map()
const downloadJobs = new Map()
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

function downloadUrlWithProgress(remoteUrl, destPath, onProgress, signal, redirectsLeft = 8) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Canceled'))
    if (redirectsLeft <= 0) return reject(new Error('Too many redirects'))
    let parsedUrl
    try {
      parsedUrl = new URL(remoteUrl)
    } catch {
      return reject(new Error('Invalid download URL'))
    }
    const client = parsedUrl.protocol === 'https:' ? https : http
    const headers = {
      'User-Agent': 'SoniX-Desktop-Updater/1.0',
      Accept: 'application/octet-stream, */*',
    }
    const partPath = `${destPath}.part`
    let settled = false
    const done = (err, result) => {
      if (settled) return
      settled = true
      if (err) {
        fs.unlink(partPath, () => {})
        reject(err)
      } else {
        resolve(result)
      }
    }

    const req = client.get(remoteUrl, { headers }, (res) => {
      if (
        (res.statusCode === 301 ||
          res.statusCode === 302 ||
          res.statusCode === 303 ||
          res.statusCode === 307 ||
          res.statusCode === 308) &&
        res.headers.location
      ) {
        res.resume()
        const nextUrl = new URL(res.headers.location, remoteUrl).toString()
        settled = true
        return resolve(
          downloadUrlWithProgress(nextUrl, destPath, onProgress, signal, redirectsLeft - 1)
        )
      }
      if (res.statusCode !== 200 && res.statusCode !== 206) {
        res.resume()
        return done(new Error(`HTTP ${res.statusCode}`))
      }
      const total = Number(res.headers['content-length']) || 0
      let got = 0
      let lastPct = -1
      let lastEmit = 0
      const file = fs.createWriteStream(partPath)

      res.on('data', (chunk) => {
        got += chunk.length
        const now = Date.now()
        const pct = total > 0 ? Math.min(99, Math.round((got / total) * 100)) : 50
        if (onProgress && (pct !== lastPct || now - lastEmit >= 120)) {
          lastPct = pct
          lastEmit = now
          onProgress(got, total, pct)
        }
      })
      res.on('error', (err) => {
        file.destroy()
        done(err)
      })
      file.on('error', (err) => {
        res.destroy()
        done(err)
      })
      file.on('finish', () => {
        file.close((closeErr) => {
          if (closeErr) return done(closeErr)
          fs.rename(partPath, destPath, (renErr) => {
            if (renErr) {
              // Cross-device fallback
              fs.copyFile(partPath, destPath, (cpErr) => {
                fs.unlink(partPath, () => {})
                if (cpErr) return done(cpErr)
                if (onProgress) onProgress(got, total || got, 100)
                done(null, destPath)
              })
              return
            }
            if (onProgress) onProgress(got, total || got, 100)
            done(null, destPath)
          })
        })
      })
      res.pipe(file)
    })

    req.setTimeout(45000, () => {
      req.destroy(new Error('Download timed out'))
    })

    if (signal) {
      const onAbort = () => {
        req.destroy()
        done(new Error('Canceled'))
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }
    req.on('error', (err) => done(err))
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
    if (activeUpdaterReq) {
      try { activeUpdaterReq.abort() } catch {}
      activeUpdaterReq = null
    }
    const safe = String(fileName || 'SoniX-Setup.exe').replace(/[<>:"/\\|?*\x00-\x1F]+/g, '') || 'SoniX-Setup.exe'
    const dlDir = app.getPath('downloads')
    try { await fs.promises.mkdir(dlDir, { recursive: true }) } catch {}
    const dest = path.join(dlDir, safe)
    const ctl = new AbortController()
    activeUpdaterReq = ctl
    try {
      await downloadUrlWithProgress(
        exeUrl,
        dest,
        (got, total, pct) => {
          const progress = typeof pct === 'number' ? pct : (total > 0 ? Math.min(99, Math.round((got / total) * 100)) : 50)
          if (!e.sender.isDestroyed()) e.sender.send('updater:progress', { progress, got, total })
        },
        ctl.signal
      )
      return { ok: true, filePath: dest }
    } catch (err) {
      return { ok: false, error: err?.message || String(err) }
    } finally {
      if (activeUpdaterReq === ctl) activeUpdaterReq = null
    }
  })

  ipcMain.handle('updater:cancel', () => {
    if (activeUpdaterReq) {
      try { activeUpdaterReq.abort() } catch {}
      activeUpdaterReq = null
      return true
    }
    return false
  })

  ipcMain.handle('updater:install', async (_e, filePath) => {
    if (!filePath || !fs.existsSync(filePath)) return { ok: false, error: 'Installer file not found.' }
    try {
      const openErr = await shell.openPath(filePath)
      if (openErr) return { ok: false, error: openErr }
      // Close SoniX shortly after launching the NSIS installer so the exe is not locked
      setTimeout(() => {
        try { app.quit() } catch {}
      }, 900)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err?.message || String(err) }
    }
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

  fs.mkdirSync(path.dirname(YTDLP_PATH), { recursive: true })
  const tempPath = `${YTDLP_PATH}.download`
  console.log('Downloading standalone yt-dlp.exe (one-time setup)...')
  downloadingYtDlp = new Promise((resolve, reject) => {
    let settled = false
    const fail = (error) => {
      if (settled) return
      settled = true
      fs.unlink(tempPath, () => {})
      reject(error)
    }
    const download = (targetUrl, redirectsLeft = 5) => {
      if (redirectsLeft < 0) return fail(new Error('Too many redirects downloading yt-dlp.exe'))
      const request = https.get(targetUrl, (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
          res.resume()
          return download(new URL(res.headers.location, targetUrl).toString(), redirectsLeft - 1)
        }
        if (res.statusCode !== 200) {
          res.resume()
          return fail(new Error(`Failed to download yt-dlp.exe (HTTP ${res.statusCode})`))
        }
        const file = fs.createWriteStream(tempPath)
        res.on('error', fail)
        file.on('error', fail)
        file.on('finish', () => {
          file.close((closeError) => {
            if (closeError) return fail(closeError)
            fs.rename(tempPath, YTDLP_PATH, (renameError) => {
              if (renameError) return fail(renameError)
              settled = true
              console.log('yt-dlp.exe saved to:', YTDLP_PATH)
              resolve(YTDLP_PATH)
            })
          })
        })
        res.pipe(file)
      })
      request.setTimeout(30000, () => request.destroy(new Error('Timed out downloading yt-dlp.exe')))
      request.on('error', fail)
    }
    download('https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe')
  }).finally(() => {
    downloadingYtDlp = null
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
function downloadUrlToFile(remoteUrl, destPath, onProgress, redirectsLeft = 5) {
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
              downloadUrlToFile(new URL(res.headers.location, remoteUrl).toString(), destPath, onProgress, redirectsLeft - 1)
          )
        }
        if (res.statusCode !== 200 && res.statusCode !== 206) {
          res.resume()
          return reject(new Error(`HTTP ${res.statusCode}`))
        }
        const total = Number(res.headers['content-length']) || null
        let received = 0
        onProgress(received, total)
        res.on('data', (chunk) => {
          received += chunk.length
          onProgress(received, total)
        })
        const file = fs.createWriteStream(destPath)
        let settled = false
        const fail = (error) => {
          if (settled) return
          settled = true
          res.destroy()
          file.destroy()
          fs.unlink(destPath, () => {})
          reject(error)
        }
        res.pipe(file)
        res.on('aborted', () => fail(new Error('Download connection ended early')))
        res.on('error', fail)
        file.on('finish', () => file.close((error) => {
          if (error) return fail(error)
          settled = true
          resolve(destPath)
        }))
        file.on('error', fail)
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
  fs.mkdirSync(DOWNLOADS_DIR, { recursive: true })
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

    if (parsed.pathname === '/playlist') {
      const rawUrl = String(parsed.query.url || '').trim()
      let playlistUrl = ''
      if (/^https?:\/\/(www\.|music\.)?(youtube\.com|youtu\.be)\//i.test(rawUrl)) {
        try {
          const u = new URL(rawUrl)
          const listId = u.searchParams.get('list')
          if (listId) playlistUrl = `https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}`
        } catch {}
      } else if (/^[A-Za-z0-9_-]{10,}$/.test(rawUrl)) {
        playlistUrl = `https://www.youtube.com/playlist?list=${encodeURIComponent(rawUrl)}`
      }
      if (!playlistUrl) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify({ ok: false, error: 'Please paste a valid public YouTube playlist link (must contain list=...).' }))
      }
      try {
        const exe = await ensureYtDlp()
        const jsonOut = await new Promise((resolve, reject) => {
          execFile(
            exe,
            ['--flat-playlist', '-J', '--no-warnings', '--no-check-certificates', '--playlist-end', '150', playlistUrl],
            { windowsHide: true, maxBuffer: 25 * 1024 * 1024, timeout: 45000 },
            (err, stdout, stderr) => {
              if (err) return reject(new Error(String(stderr || err.message).trim().slice(0, 220)))
              resolve(String(stdout || ''))
            }
          )
        })
        const data = JSON.parse(jsonOut)
        const entries = Array.isArray(data.entries) ? data.entries : []
        const tracks = entries
          .filter((e) => e && e.id && e.title && !/^\[(deleted|private)\s+video\]$/i.test(String(e.title).trim()))
          .map((e) => {
            const vid = String(e.id)
            const thumbs = Array.isArray(e.thumbnails) ? e.thumbnails : []
            const art = thumbs.length ? thumbs[thumbs.length - 1].url : `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`
            return {
              id: `ytm-${vid}`,
              videoId: vid,
              title: String(e.title).trim(),
              artist: String(e.uploader || e.channel || data.uploader || 'YouTube').trim(),
              album: String(data.title || 'YouTube Playlist').trim(),
              art,
              dur: Math.round(Number(e.duration) || 0),
            }
          })
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify({
          ok: true,
          title: String(data.title || 'YouTube Playlist').trim(),
          tracks,
        }))
      } catch (err) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify({
          ok: false,
          error: 'Could not load playlist. Make sure it is public (not private). ' + (err?.message || ''),
        }))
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

    if (parsed.pathname === '/download-progress') {
      const job = downloadJobs.get(String(parsed.query.id || ''))
      res.writeHead(job ? 200 : 404, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify(job || { ok: false, error: 'Download not found' }))
    }

    // RELIABLE 1-CLICK OFFLINE DOWNLOADER (Uses cached direct stream URL first!)
    if (parsed.pathname === '/download') {
      const q = parsed.query.q
      const vidId = parsed.query.id
      const jobId = String(parsed.query.job || '')
      if (!jobId) {
        res.writeHead(400, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify({ ok: false, error: 'Missing download job ID' }))
      }
      const safeTitle = String(parsed.query.title || q || 'track')
        .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '')
        .trim()
        .slice(0, 80) || 'track'

      const fileName = `${safeTitle}.m4a`
      const destPath = path.join(DOWNLOADS_DIR, fileName)
      downloadJobs.set(jobId, { phase: 'resolving', percent: null, received: 0, total: null })
      const clearJobLater = () => setTimeout(() => downloadJobs.delete(jobId), 30000)

      try {
        const directUrl = await resolveDirectUrl({
          q,
          vidId,
          targetDur: 0,
          isVideo: false,
        })
        if (!directUrl) throw new Error('Could not resolve audio stream')

        downloadJobs.set(jobId, { phase: 'downloading', percent: null, received: 0, total: null })
        await downloadUrlToFile(directUrl, destPath, (received, total) => {
          downloadJobs.set(jobId, {
            phase: 'downloading',
            percent: total ? Math.min(99, Math.floor((received / total) * 100)) : null,
            received,
            total,
          })
        })

        downloadJobs.set(jobId, { phase: 'complete', percent: 100, received: 0, total: null })
        clearJobLater()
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
        downloadJobs.set(jobId, { phase: 'error', percent: null, received: 0, total: null })
        clearJobLater()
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
  registerLastFm(() => mainWin)
  startLocalAudioServer()
  createWindow()
  setupExtras(mainWin)
  registerOverlay(getArtForPath)
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})