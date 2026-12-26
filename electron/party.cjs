// SoniX Listen Together (Party Room) server — zero external dependencies.
// Uses HTTP POST + Server-Sent Events (SSE) on port 45680 so friends on the same
// Wi-Fi / LAN (or through a tunnel) can sync playback in real time.
const http = require('http')
const os = require('os')
const crypto = require('crypto')
const { ipcMain } = require('electron')

const PORT = 45680

let server = null
let roomCode = ''
let clients = new Set()
let hostState = {
  track: null,
  playing: false,
  position: 0,
  updatedAt: 0,
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
}

function getLanIp() {
  const nets = os.networkInterfaces()
  for (const name of Object.keys(nets)) {
    for (const ni of nets[name] || []) {
      if (ni.family === 'IPv4' && !ni.internal) return ni.address
    }
  }
  return '127.0.0.1'
}

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
  for (const res of clients) {
    try {
      res.write(payload)
    } catch {
      clients.delete(res)
    }
  }
}

function getStatus() {
  return {
    hosting: !!server,
    port: PORT,
    roomCode,
    url: server ? `http://${getLanIp()}:${PORT}` : '',
    localUrl: server ? `http://127.0.0.1:${PORT}` : '',
    listeners: clients.size,
  }
}

function startPartyServer(code) {
  if (server) return Promise.resolve({ ok: true, ...getStatus() })
  roomCode = String(code || crypto.randomBytes(3).toString('hex').toUpperCase())
  return new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, CORS)
        return res.end()
      }
      let u
      try {
        u = new URL(req.url, `http://127.0.0.1:${PORT}`)
      } catch {
        res.writeHead(400, CORS)
        return res.end('Bad request')
      }

      const qCode = String(u.searchParams.get('code') || '').trim().toUpperCase()
      if (qCode !== roomCode) {
        res.writeHead(403, { ...CORS, 'Content-Type': 'application/json' })
        return res.end(JSON.stringify({ ok: false, error: 'Invalid room code' }))
      }

      if (u.pathname === '/state') {
        res.writeHead(200, { ...CORS, 'Content-Type': 'application/json' })
        return res.end(JSON.stringify({ ok: true, ...hostState, listeners: clients.size }))
      }

      if (u.pathname === '/events') {
        res.writeHead(200, {
          ...CORS,
          'Content-Type': 'text/event-stream; charset=utf-8',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        })
        clients.add(res)
        res.write(`event: state\ndata: ${JSON.stringify({ ...hostState, listeners: clients.size })}\n\n`)
        broadcast('listeners', { count: clients.size })
        req.on('close', () => {
          clients.delete(res)
          broadcast('listeners', { count: clients.size })
        })
        return
      }

      res.writeHead(404, CORS)
      res.end('Not found')
    })

    s.on('error', (err) => {
      server = null
      resolve({
        ok: false,
        hosting: false,
        error: err?.code === 'EADDRINUSE' ? `Port ${PORT} is already in use` : err?.message || String(err),
      })
    })

    s.listen(PORT, '0.0.0.0', () => {
      server = s
      resolve({ ok: true, ...getStatus() })
    })
  })
}

function stopPartyServer() {
  for (const res of clients) {
    try { res.end() } catch {}
  }
  clients.clear()
  if (server) {
    const s = server
    server = null
    try { s.close() } catch {}
  }
  roomCode = ''
  return getStatus()
}

function registerParty() {
  ipcMain.handle('party:host', (_e, code) => startPartyServer(code))
  ipcMain.handle('party:stop', () => stopPartyServer())
  ipcMain.handle('party:status', () => getStatus())
  ipcMain.on('party:broadcast', (_e, nextState) => {
    if (!server || !nextState || typeof nextState !== 'object') return
    hostState = {
      track: nextState.track || null,
      playing: !!nextState.playing,
      position: Number(nextState.position) || 0,
      updatedAt: Date.now(),
    }
    broadcast('state', { ...hostState, listeners: clients.size })
  })
}

module.exports = { registerParty, PORT }
