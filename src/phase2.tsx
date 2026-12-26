import React, { useEffect, useRef, useState } from 'react'

export type P2Track = {
  id: string
  title: string
  artist: string
  album: string
  art: string
  dur: number
  src: string
  vidSrc: string
  videoId?: string
  searchQ?: string
}

export type P2LibTrack = {
  id: string
  path: string
  title: string
  artist: string
  album: string
  dur: number
  mtime?: number
  size?: number
}

export type P2PlayStats = {
  plays: Record<string, { n: number; last: number }>
  recent: P2Track[]
}

export type SmartPlaylist = {
  id: string
  name: string
  desc: string
  tracks: P2Track[]
}

export type TrackGroup = {
  key: string
  name: string
  subtitle: string
  art: string
  totalDur: number
  tracks: P2LibTrack[]
}

export type TrackTrim = { start: number; end: number | null }

export const LS_TRIMS = 'ibaila-trims'
const LS_WAVEFORMS = 'ibaila-waveforms'

export function loadTrims(): Record<string, TrackTrim> {
  try {
    const raw = localStorage.getItem(LS_TRIMS)
    if (!raw) return {}
    const j = JSON.parse(raw)
    return j && typeof j === 'object' ? j : {}
  } catch {
    return {}
  }
}

export function saveTrims(map: Record<string, TrackTrim>) {
  try {
    localStorage.setItem(LS_TRIMS, JSON.stringify(map))
  } catch {}
}

function normKey(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

// ───────────────────────── Smart Playlists ─────────────────────────
export function buildSmartPlaylists(
  libTracks: P2LibTrack[],
  playStats: P2PlayStats,
  libToTrack: (l: P2LibTrack) => P2Track
): SmartPlaylist[] {
  const byId = new Map<string, P2Track>()
  libTracks.forEach((l) => byId.set(l.id, libToTrack(l)))
  playStats.recent.forEach((t) => {
    if (!byId.has(t.id)) byId.set(t.id, t)
  })

  const mostPlayed = Object.entries(playStats.plays)
    .filter(([, e]) => e.n > 0)
    .sort((a, b) => b[1].n - a[1].n || b[1].last - a[1].last)
    .map(([id]) => byId.get(id))
    .filter((t): t is P2Track => !!t)
    .slice(0, 50)

  const neverPlayed = libTracks
    .filter((l) => !playStats.plays[l.id]?.n)
    .map(libToTrack)
    .slice(0, 100)

  const shortTracks = libTracks
    .filter((l) => l.dur > 0 && l.dur < 180)
    .map(libToTrack)
    .slice(0, 100)

  const recentlyAdded = [...libTracks]
    .sort((a, b) => (b.mtime || 0) - (a.mtime || 0))
    .map(libToTrack)
    .slice(0, 50)

  const out: SmartPlaylist[] = [
    { id: 'smart:most-played', name: 'Most Played', desc: 'Your highest play-count tracks', tracks: mostPlayed },
    { id: 'smart:recently-added', name: 'Recently Added', desc: 'Newest files in your local library', tracks: recentlyAdded },
    { id: 'smart:never-played', name: 'Never Played', desc: 'Local tracks waiting for their first spin', tracks: neverPlayed },
    { id: 'smart:short', name: 'Short Tracks (< 3 min)', desc: 'Quick hits under 3 minutes', tracks: shortTracks },
  ]

  // Top artist smart playlists (artists with >= 3 local tracks)
  const artistBuckets = new Map<string, P2LibTrack[]>()
  for (const l of libTracks) {
    const k = (l.artist || 'Unknown Artist').trim()
    if (!k || k.toLowerCase() === 'unknown artist') continue
    const arr = artistBuckets.get(k) || []
    arr.push(l)
    artistBuckets.set(k, arr)
  }
  const topArtists = [...artistBuckets.entries()]
    .filter(([, arr]) => arr.length >= 3)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 3)

  for (const [artist, arr] of topArtists) {
    out.push({
      id: `smart:artist:${artist.toLowerCase()}`,
      name: `${artist} Mix`,
      desc: `${arr.length} local tracks by ${artist}`,
      tracks: arr.map(libToTrack),
    })
  }

  return out.filter((p) => p.tracks.length > 0)
}

// ───────────────────────── Artist & Album Grouping ─────────────────────────
export function groupByArtist(libTracks: P2LibTrack[], libArt: (l: P2LibTrack) => string): TrackGroup[] {
  const map = new Map<string, P2LibTrack[]>()
  for (const t of libTracks) {
    const name = (t.artist || 'Unknown Artist').trim() || 'Unknown Artist'
    const key = name.toLowerCase()
    const list = map.get(key) || []
    list.push(t)
    map.set(key, list)
  }
  return [...map.entries()]
    .map(([key, tracks]) => {
      const totalDur = tracks.reduce((s, x) => s + (x.dur || 0), 0)
      const albums = new Set(tracks.map((x) => (x.album || '').trim()).filter(Boolean))
      return {
        key,
        name: tracks[0].artist || 'Unknown Artist',
        subtitle: `${tracks.length} song${tracks.length === 1 ? '' : 's'}${albums.size ? ` · ${albums.size} album${albums.size === 1 ? '' : 's'}` : ''}`,
        art: tracks[0] ? libArt(tracks[0]) : '',
        totalDur,
        tracks,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function groupByAlbum(libTracks: P2LibTrack[], libArt: (l: P2LibTrack) => string): TrackGroup[] {
  const map = new Map<string, P2LibTrack[]>()
  for (const t of libTracks) {
    const album = (t.album || 'Single / Unknown Album').trim() || 'Single / Unknown Album'
    const artist = (t.artist || 'Unknown Artist').trim() || 'Unknown Artist'
    const key = `${album.toLowerCase()}||${artist.toLowerCase()}`
    const list = map.get(key) || []
    list.push(t)
    map.set(key, list)
  }
  return [...map.entries()]
    .map(([key, tracks]) => {
      const totalDur = tracks.reduce((s, x) => s + (x.dur || 0), 0)
      return {
        key,
        name: (tracks[0].album || 'Single / Unknown Album').trim() || 'Single / Unknown Album',
        subtitle: `${tracks[0].artist || 'Unknown Artist'} · ${tracks.length} song${tracks.length === 1 ? '' : 's'}`,
        art: tracks[0] ? libArt(tracks[0]) : '',
        totalDur,
        tracks,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

// ───────────────────────── Duplicate Finder ─────────────────────────
export function findDuplicateGroups(libTracks: P2LibTrack[]): P2LibTrack[][] {
  const map = new Map<string, P2LibTrack[]>()
  for (const t of libTracks) {
    const nt = normKey(t.title)
    const na = normKey(t.artist)
    if (!nt) continue
    const key = `${nt}|${na}`
    const arr = map.get(key) || []
    arr.push(t)
    map.set(key, arr)
  }
  const groups: P2LibTrack[][] = []
  for (const arr of map.values()) {
    if (arr.length < 2) continue
    // Cluster by duration within ±4 seconds
    const sorted = [...arr].sort((a, b) => (a.dur || 0) - (b.dur || 0))
    const dupes: P2LibTrack[] = []
    for (let i = 0; i < sorted.length; i++) {
      const cur = sorted[i]
      const matchesNeighbor =
        (i > 0 && Math.abs((cur.dur || 0) - (sorted[i - 1].dur || 0)) <= 4) ||
        (i < sorted.length - 1 && Math.abs((sorted[i + 1].dur || 0) - (cur.dur || 0)) <= 4)
      if (matchesNeighbor || !cur.dur) dupes.push(cur)
    }
    if (dupes.length >= 2) groups.push(dupes)
  }
  return groups
}

// ───────────────────────── Playlist Import / Export (.m3u, .m3u8, .pls) ─────────────────────────
export function exportM3u(name: string, tracks: P2Track[], libTracks: P2LibTrack[]): string {
  const byId = new Map(libTracks.map((l) => [l.id, l]))
  const lines = ['#EXTM3U', `#PLAYLIST:${name}`]
  for (const t of tracks) {
    const dur = Math.round(t.dur || -1)
    lines.push(`#EXTINF:${dur},${t.artist} - ${t.title}`)
    const local = byId.get(t.id)
    lines.push(local ? local.path : t.src || t.searchQ || `${t.artist} - ${t.title}`)
  }
  return lines.join('\n') + '\n'
}

export type ParsedPlaylistEntry = { title: string; artist: string; path: string; dur: number }

export function parsePlaylistText(text: string): ParsedPlaylistEntry[] {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  // Detect PLS format
  if (lines.some((l) => /^\[playlist\]$/i.test(l))) {
    const files = new Map<string, string>()
    const titles = new Map<string, string>()
    const lens = new Map<string, number>()
    for (const l of lines) {
      const mf = l.match(/^File(\d+)=(.+)$/i)
      if (mf) files.set(mf[1], mf[2].trim())
      const mt = l.match(/^Title(\d+)=(.+)$/i)
      if (mt) titles.set(mt[1], mt[2].trim())
      const ml = l.match(/^Length(\d+)=(-?\d+)$/i)
      if (ml) lens.set(ml[1], Number(ml[2]))
    }
    const out: ParsedPlaylistEntry[] = []
    for (const [idx, path] of files.entries()) {
      const rawTitle = titles.get(idx) || path.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || 'Unknown'
      let artist = 'Unknown'
      let title = rawTitle
      if (rawTitle.includes(' - ')) {
        const [a, ...rest] = rawTitle.split(' - ')
        artist = a.trim()
        title = rest.join(' - ').trim()
      }
      out.push({ artist, title, path, dur: Math.max(0, lens.get(idx) || 0) })
    }
    return out
  }

  // M3U / M3U8 format
  const out: ParsedPlaylistEntry[] = []
  let pending: { artist: string; title: string; dur: number } | null = null
  for (const l of lines) {
    if (l.startsWith('#EXTINF:')) {
      const body = l.slice('#EXTINF:'.length)
      const comma = body.indexOf(',')
      const dur = comma >= 0 ? Math.max(0, Math.round(Number(body.slice(0, comma)) || 0)) : 0
      const label = comma >= 0 ? body.slice(comma + 1).trim() : ''
      let artist = 'Unknown'
      let title = label
      if (label.includes(' - ')) {
        const [a, ...rest] = label.split(' - ')
        artist = a.trim()
        title = rest.join(' - ').trim()
      }
      pending = { artist, title, dur }
    } else if (!l.startsWith('#')) {
      const fallback = l.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || l
      out.push({
        artist: pending?.artist || (fallback.includes(' - ') ? fallback.split(' - ')[0].trim() : 'Unknown'),
        title: pending?.title || (fallback.includes(' - ') ? fallback.split(' - ').slice(1).join(' - ').trim() : fallback),
        path: l,
        dur: pending?.dur || 0,
      })
      pending = null
    }
  }
  return out
}

export function matchEntryToLocal(entry: ParsedPlaylistEntry, libTracks: P2LibTrack[]): P2LibTrack | null {
  const lowPath = (entry.path || '').toLowerCase()
  const baseName = lowPath.split(/[\\/]/).pop() || ''
  if (lowPath) {
    const exact = libTracks.find((l) => l.path.toLowerCase() === lowPath)
    if (exact) return exact
    if (baseName && baseName.includes('.')) {
      const byName = libTracks.find((l) => l.path.toLowerCase().endsWith(baseName))
      if (byName) return byName
    }
  }
  const nt = normKey(entry.title)
  const na = normKey(entry.artist)
  if (!nt) return null
  return (
    libTracks.find((l) => normKey(l.title) === nt && (!na || na === 'unknown' || normKey(l.artist) === na)) ||
    libTracks.find((l) => normKey(l.title) === nt) ||
    null
  )
}

// ───────────────────────── Waveform Peak Decoder & Component ─────────────────────────
const waveMem = new Map<string, number[]>()

function loadWaveCache(): Record<string, number[]> {
  try {
    const raw = localStorage.getItem(LS_WAVEFORMS)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

function saveWaveCache(id: string, peaks: number[]) {
  try {
    const cache = loadWaveCache()
    cache[id] = peaks.map((p) => Math.round(p * 100) / 100)
    const keys = Object.keys(cache)
    if (keys.length > 50) {
      keys.slice(0, keys.length - 50).forEach((k) => delete cache[k])
    }
    localStorage.setItem(LS_WAVEFORMS, JSON.stringify(cache))
  } catch {}
}

export function canDecodeWaveform(src?: string): boolean {
  if (!src) return false
  return src.startsWith('sonix-media://local/') || src.startsWith('blob:')
}

export async function decodeWaveformPeaks(id: string, src: string, bars = 72): Promise<number[] | null> {
  if (!canDecodeWaveform(src)) return null
  if (waveMem.has(id)) return waveMem.get(id)!
  const cached = loadWaveCache()[id]
  if (Array.isArray(cached) && cached.length === bars) {
    waveMem.set(id, cached)
    return cached
  }
  try {
    const res = await fetch(src)
    if (!res.ok) return null
    const buf = await res.arrayBuffer()
    const Ctx = window.AudioContext || (window as any).webkitAudioContext
    if (!Ctx) return null
    const ctx = new Ctx()
    const audioBuf = await ctx.decodeAudioData(buf.slice(0))
    const ch = audioBuf.getChannelData(0)
    const step = Math.max(1, Math.floor(ch.length / bars))
    const peaks: number[] = []
    let max = 0.001
    for (let i = 0; i < bars; i++) {
      let sum = 0
      const start = i * step
      const end = Math.min(ch.length, start + step)
      const stride = Math.max(1, Math.floor((end - start) / 256))
      let n = 0
      for (let j = start; j < end; j += stride) {
        sum += Math.abs(ch[j])
        n++
      }
      const val = n ? sum / n : 0
      peaks.push(val)
      if (val > max) max = val
    }
    ctx.close().catch(() => {})
    const normalized = peaks.map((p) => Math.max(0.08, Math.min(1, p / max)))
    waveMem.set(id, normalized)
    saveWaveCache(id, normalized)
    return normalized
  } catch {
    return null
  }
}

export async function detectSilenceBounds(src: string): Promise<{ start: number; end: number } | null> {
  if (!canDecodeWaveform(src)) return null
  try {
    const res = await fetch(src)
    if (!res.ok) return null
    const buf = await res.arrayBuffer()
    const Ctx = window.AudioContext || (window as any).webkitAudioContext
    if (!Ctx) return null
    const ctx = new Ctx()
    const audioBuf = await ctx.decodeAudioData(buf.slice(0))
    const ch = audioBuf.getChannelData(0)
    const sr = audioBuf.sampleRate
    const thresh = 0.015
    let first = 0
    for (let i = 0; i < ch.length; i += 64) {
      if (Math.abs(ch[i]) > thresh) {
        first = i
        break
      }
    }
    let last = ch.length - 1
    for (let i = ch.length - 1; i >= first; i -= 64) {
      if (Math.abs(ch[i]) > thresh) {
        last = i
        break
      }
    }
    ctx.close().catch(() => {})
    const start = Math.max(0, Math.floor((first / sr) * 10) / 10)
    const end = Math.min(audioBuf.duration, Math.ceil((last / sr) * 10) / 10)
    if (end <= start + 1) return null
    return { start, end }
  } catch {
    return null
  }
}

export const WaveformBar = ({
  trackId,
  src,
  progress,
  onSeek,
  className = '',
}: {
  trackId?: string
  src?: string
  progress: number
  onSeek: (ratio: number) => void
  className?: string
}) => {
  const [peaks, setPeaks] = useState<number[] | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!trackId || !src || !canDecodeWaveform(src)) {
      setPeaks(null)
      return
    }
    let cancelled = false
    decodeWaveformPeaks(trackId, src, 72).then((p) => {
      if (!cancelled) setPeaks(p)
    })
    return () => {
      cancelled = true
    }
  }, [trackId, src])

  useEffect(() => {
    const c = canvasRef.current
    if (!c || !peaks) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    const w = c.width
    const h = c.height
    ctx.clearRect(0, 0, w, h)
    const n = peaks.length
    const gap = 2
    const bw = Math.max(2, (w - gap * (n - 1)) / n)
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ff7b24'
    for (let i = 0; i < n; i++) {
      const p = peaks[i]
      const bh = Math.max(3, p * (h - 2))
      const x = i * (bw + gap)
      const y = (h - bh) / 2
      const active = i / n <= progress
      ctx.fillStyle = active ? accent : 'rgba(255,255,255,0.28)'
      ctx.beginPath()
      ctx.roundRect(x, y, bw, bh, 2)
      ctx.fill()
    }
  }, [peaks, progress])

  if (!peaks) return null

  return (
    <canvas
      ref={canvasRef}
      width={360}
      height={24}
      className={className}
      style={{ width: '100%', height: 22, cursor: 'pointer', display: 'block' }}
      title="Waveform seek bar — click to seek"
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect()
        onSeek(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)))
      }}
    />
  )
}
