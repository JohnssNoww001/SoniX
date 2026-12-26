const { app, ipcMain, safeStorage, shell } = require('electron')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const https = require('https')

const API_URL = 'https://ws.audioscrobbler.com/2.0/'
let pendingToken = null

function configPath() {
  return path.join(app.getPath('userData'), 'lastfm-credentials.bin')
}

function readConfig() {
  const file = configPath()
  if (!fs.existsSync(file)) return null
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure credential storage is unavailable on this device.')
  }
  const encrypted = fs.readFileSync(file)
  return JSON.parse(safeStorage.decryptString(encrypted))
}

function writeConfig(config) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure credential storage is unavailable on this device.')
  }
  const file = configPath()
  const tempFile = `${file}.tmp`
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(tempFile, safeStorage.encryptString(JSON.stringify(config)))
  fs.renameSync(tempFile, file)
}

function sign(params, secret) {
  const values = Object.keys(params)
    .filter((key) => key !== 'format' && key !== 'callback' && key !== 'api_sig')
    .sort()
    .map((key) => `${key}${params[key]}`)
    .join('')
  return crypto.createHash('md5').update(`${values}${secret}`).digest('hex')
}

function request(params, secret) {
  const body = new URLSearchParams({
    ...params,
    api_sig: sign(params, secret),
    format: 'json',
  }).toString()

  return new Promise((resolve, reject) => {
    const req = https.request(
      API_URL,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(body),
          'User-Agent': 'SoniX Music Player',
        },
      },
      (res) => {
        let response = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          response += chunk
          if (response.length > 1024 * 1024) req.destroy(new Error('Last.fm response was too large.'))
        })
        res.on('end', () => {
          try {
            const data = JSON.parse(response)
            if (data.error) {
              return reject(new Error(`Last.fm error ${data.error}: ${data.message || 'Request failed.'}`))
            }
            if (res.statusCode < 200 || res.statusCode >= 300) {
              return reject(new Error(`Last.fm returned HTTP ${res.statusCode}.`))
            }
            resolve(data)
          } catch (error) {
            reject(error instanceof Error ? error : new Error('Could not read Last.fm response.'))
          }
        })
      }
    )
    req.setTimeout(15000, () => req.destroy(new Error('Last.fm request timed out.')))
    req.on('error', reject)
    req.end(body)
  })
}

function requireCredentials(config) {
  if (!config?.apiKey || !config?.apiSecret) {
    throw new Error('Enter your Last.fm API key and shared secret first.')
  }
  return config
}

function registerLastFm(getMainWindow) {
  const assertWindow = (event) => {
    const win = getMainWindow()
    if (!win || event.sender !== win.webContents) {
      throw new Error('Last.fm request came from an untrusted window.')
    }
  }

  ipcMain.handle('lastfm:status', (event) => {
    assertWindow(event)
    const config = readConfig()
    return {
      configured: !!(config?.apiKey && config?.apiSecret),
      connected: !!config?.sessionKey,
      username: config?.username || '',
    }
  })

  ipcMain.handle('lastfm:credentials', (event, credentials) => {
    assertWindow(event)
    const apiKey = String(credentials?.apiKey || '').trim()
    const apiSecret = String(credentials?.apiSecret || '').trim()
    if (!/^[\w-]{8,128}$/.test(apiKey) || !/^[\w-]{8,128}$/.test(apiSecret)) {
      throw new Error('Enter a valid Last.fm API key and shared secret.')
    }
    const previous = readConfig()
    const sameApplication = previous?.apiKey === apiKey && previous?.apiSecret === apiSecret
    const next = sameApplication
      ? { ...previous, apiKey, apiSecret }
      : { apiKey, apiSecret }
    writeConfig(next)
    return { configured: true, connected: !!next.sessionKey, username: next.username || '' }
  })

  ipcMain.handle('lastfm:begin-auth', async (event) => {
    assertWindow(event)
    const config = requireCredentials(readConfig())
    const data = await request({ method: 'auth.getToken', api_key: config.apiKey }, config.apiSecret)
    if (!data.token) throw new Error('Last.fm did not return an authorization token.')
    pendingToken = data.token
    const url = `https://www.last.fm/api/auth/?api_key=${encodeURIComponent(config.apiKey)}&token=${encodeURIComponent(data.token)}`
    await shell.openExternal(url)
    return { opened: true }
  })

  ipcMain.handle('lastfm:complete-auth', async (event) => {
    assertWindow(event)
    if (!pendingToken) throw new Error('Start Last.fm authorization before completing sign-in.')
    const config = requireCredentials(readConfig())
    const data = await request({
      method: 'auth.getSession',
      api_key: config.apiKey,
      token: pendingToken,
    }, config.apiSecret)
    pendingToken = null
    const session = data.session
    if (!session?.key || !session?.name) throw new Error('Last.fm did not return a user session.')
    const next = { ...config, sessionKey: session.key, username: session.name }
    writeConfig(next)
    return { configured: true, connected: true, username: session.name }
  })

  ipcMain.handle('lastfm:disconnect', (event) => {
    assertWindow(event)
    const config = readConfig()
    pendingToken = null
    if (config) writeConfig({ apiKey: config.apiKey, apiSecret: config.apiSecret })
    return { configured: !!config?.apiKey, connected: false, username: '' }
  })

  ipcMain.handle('lastfm:scrobble', async (event, track) => {
    assertWindow(event)
    const config = requireCredentials(readConfig())
    if (!config.sessionKey) throw new Error('Connect a Last.fm account before scrobbling.')
    const artist = String(track?.artist || '').trim().slice(0, 256)
    const title = String(track?.title || '').trim().slice(0, 256)
    const timestamp = Number(track?.timestamp)
    const duration = Math.floor(Number(track?.duration))
    if (!artist || !title || !Number.isInteger(timestamp) || !Number.isFinite(duration) || duration < 30) {
      throw new Error('This track does not have enough valid metadata to scrobble.')
    }
    return request({
      method: 'track.scrobble',
      api_key: config.apiKey,
      sk: config.sessionKey,
      artist,
      track: title,
      timestamp: String(timestamp),
      duration: String(duration),
      ...(track?.album ? { album: String(track.album).slice(0, 256) } : {}),
    }, config.apiSecret)
  })
}

module.exports = { registerLastFm }
