import React, { useMemo } from 'react'

export type WrappedTrackLite = {
  id: string
  title: string
  artist: string
  album: string
  art: string
  dur: number
  src?: string
  videoId?: string
  searchQ?: string
}

export type WrappedLog = {
  totalSeconds: number
  days: Record<string, number> // 'YYYY-MM-DD' -> seconds
  hours: number[] // length 24 -> play counts
  artists: Record<string, { plays: number; secs: number }>
  albums: Record<string, { plays: number; artist: string }>
}

export const LS_WRAPPED = 'ibaila-wrapped-log'

export function emptyWrappedLog(): WrappedLog {
  return {
    totalSeconds: 0,
    days: {},
    hours: Array(24).fill(0),
    artists: {},
    albums: {},
  }
}

export function loadWrappedLog(): WrappedLog {
  try {
    const raw = localStorage.getItem(LS_WRAPPED)
    if (!raw) return emptyWrappedLog()
    const j = JSON.parse(raw)
    return {
      totalSeconds: Number(j.totalSeconds) || 0,
      days: j.days && typeof j.days === 'object' ? j.days : {},
      hours: Array.isArray(j.hours) && j.hours.length === 24 ? j.hours.map((n: any) => Number(n) || 0) : Array(24).fill(0),
      artists: j.artists && typeof j.artists === 'object' ? j.artists : {},
      albums: j.albums && typeof j.albums === 'object' ? j.albums : {},
    }
  } catch {
    return emptyWrappedLog()
  }
}

export function saveWrappedLog(log: WrappedLog) {
  try {
    localStorage.setItem(LS_WRAPPED, JSON.stringify(log))
  } catch {}
}

function dayKey(d = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function recordWrappedPlay(log: WrappedLog, t: WrappedTrackLite): WrappedLog {
  const now = new Date()
  const dk = dayKey(now)
  const hr = now.getHours()
  const secs = Math.max(30, Math.min(900, Math.round(t.dur || 180)))
  const artist = (t.artist || 'Unknown Artist').trim() || 'Unknown Artist'
  const album = (t.album || '').trim()

  const days = { ...log.days, [dk]: (log.days[dk] || 0) + secs }
  const hours = log.hours.slice()
  hours[hr] = (hours[hr] || 0) + 1

  const artists = { ...log.artists }
  const ae = artists[artist] || { plays: 0, secs: 0 }
  artists[artist] = { plays: ae.plays + 1, secs: ae.secs + secs }

  const albums = { ...log.albums }
  if (album && album.toLowerCase() !== 'auto-radio mix') {
    const al = albums[album] || { plays: 0, artist }
    albums[album] = { plays: al.plays + 1, artist }
  }

  return {
    totalSeconds: log.totalSeconds + secs,
    days,
    hours,
    artists,
    albums,
  }
}

export function computeStreak(days: Record<string, number>): number {
  let streak = 0
  const d = new Date()
  while (true) {
    const k = dayKey(d)
    if (days[k] && days[k] > 0) {
      streak++
      d.setDate(d.getDate() - 1)
    } else if (streak === 0) {
      // Allow yesterday if user hasn't played yet today
      d.setDate(d.getDate() - 1)
      const prev = dayKey(d)
      if (days[prev] && days[prev] > 0) {
        streak++
        d.setDate(d.getDate() - 1)
      } else {
        break
      }
    } else {
      break
    }
  }
  return streak
}

export function exportWrappedCard(log: WrappedLog, totalPlays: number) {
  const c = document.createElement('canvas')
  c.width = 1080
  c.height = 1080
  const ctx = c.getContext('2d')
  if (!ctx) return

  const grad = ctx.createLinearGradient(0, 0, 1080, 1080)
  grad.addColorStop(0, '#0f0c14')
  grad.addColorStop(0.55, '#1d1224')
  grad.addColorStop(1, '#2b160c')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 1080, 1080)

  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ff7b24'
  ctx.fillStyle = accent
  ctx.font = 'bold 28px system-ui, Segoe UI, sans-serif'
  ctx.fillText('SONIX WRAPPED', 84, 110)

  ctx.fillStyle = '#ffffff'
  ctx.font = '800 68px system-ui, Segoe UI, sans-serif'
  const mins = Math.round(log.totalSeconds / 60)
  ctx.fillText(`${mins.toLocaleString()} min`, 84, 215)
  ctx.fillStyle = 'rgba(255,255,255,0.65)'
  ctx.font = '500 30px system-ui, Segoe UI, sans-serif'
  ctx.fillText(`${totalPlays} plays  ·  ${computeStreak(log.days)}-day streak`, 84, 268)

  const topArtists = Object.entries(log.artists)
    .sort((a, b) => b[1].plays - a[1].plays)
    .slice(0, 5)
  ctx.fillStyle = accent
  ctx.font = '700 24px system-ui, Segoe UI, sans-serif'
  ctx.fillText('TOP ARTISTS', 84, 370)
  ctx.fillStyle = '#fff'
  ctx.font = '700 38px system-ui, Segoe UI, sans-serif'
  if (topArtists.length === 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.45)'
    ctx.fillText('Start listening to build your recap!', 84, 435)
  } else {
    topArtists.forEach(([name, data], i) => {
      ctx.fillStyle = '#ffffff'
      ctx.fillText(`${i + 1}. ${name.slice(0, 26)}`, 84, 435 + i * 68)
      ctx.fillStyle = 'rgba(255,255,255,0.55)'
      ctx.font = '500 26px system-ui, Segoe UI, sans-serif'
      ctx.fillText(`${data.plays} plays`, 790, 435 + i * 68)
      ctx.font = '700 38px system-ui, Segoe UI, sans-serif'
    })
  }

  // Mini 24h heatmap at bottom
  const maxHr = Math.max(1, ...log.hours)
  ctx.fillStyle = accent
  ctx.font = '700 22px system-ui, Segoe UI, sans-serif'
  ctx.fillText('LISTENING BY HOUR', 84, 835)
  for (let h = 0; h < 24; h++) {
    const ratio = (log.hours[h] || 0) / maxHr
    const bh = Math.max(8, ratio * 110)
    const x = 84 + h * 38
    ctx.fillStyle = ratio > 0.01 ? accent : 'rgba(255,255,255,0.14)'
    ctx.globalAlpha = ratio > 0.01 ? 0.35 + ratio * 0.65 : 1
    ctx.beginPath()
    ctx.roundRect(x, 975 - bh, 26, bh, 6)
    ctx.fill()
  }
  ctx.globalAlpha = 1
  ctx.fillStyle = 'rgba(255,255,255,0.45)'
  ctx.font = '600 20px system-ui, Segoe UI, sans-serif'
  ctx.fillText('Generated by SoniX', 84, 1030)

  const a = document.createElement('a')
  a.download = `sonix-wrapped-${dayKey()}.png`
  a.href = c.toDataURL('image/png')
  a.click()
}

export const WrappedModal = ({
  open,
  onClose,
  log,
  totalPlays,
  autoShow,
  onToggleAutoShow,
  topTrackTitle,
}: {
  open: boolean
  onClose: () => void
  log: WrappedLog
  totalPlays: number
  autoShow: boolean
  onToggleAutoShow: (v: boolean) => void
  topTrackTitle?: string
}) => {
  const topArtists = useMemo(
    () =>
      Object.entries(log.artists)
        .sort((a, b) => b[1].plays - a[1].plays)
        .slice(0, 5),
    [log.artists]
  )
  const topAlbums = useMemo(
    () =>
      Object.entries(log.albums)
        .sort((a, b) => b[1].plays - a[1].plays)
        .slice(0, 4),
    [log.albums]
  )
  const streak = useMemo(() => computeStreak(log.days), [log.days])
  const maxHr = useMemo(() => Math.max(1, ...log.hours), [log.hours])

  if (!open) return null

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9990,
        background: 'rgba(6,5,10,0.78)',
        backdropFilter: 'blur(18px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(640px, 100%)',
          maxHeight: '88vh',
          overflowY: 'auto',
          borderRadius: 20,
          background: 'linear-gradient(145deg, rgba(24,18,32,0.96), rgba(34,20,14,0.96))',
          border: '1px solid rgba(255,255,255,0.14)',
          boxShadow: '0 24px 80px rgba(0,0,0,0.65)',
          padding: 24,
          color: '#fff',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div>
            <div style={{ fontSize: 11, letterSpacing: 2, fontWeight: 800, color: 'var(--accent, #ff7b24)' }}>
              SONIX WRAPPED
            </div>
            <div style={{ fontSize: 22, fontWeight: 800, marginTop: 2 }}>Your Listening Recap</div>
          </div>
          <button className="lib-x" onClick={onClose} title="Close">✕</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, marginBottom: 16 }}>
          <div style={{ padding: 14, borderRadius: 12, background: 'rgba(255,255,255,0.06)' }}>
            <div style={{ fontSize: 11, opacity: 0.65 }}>Listening Time</div>
            <div style={{ fontSize: 22, fontWeight: 800, marginTop: 2 }}>{Math.round(log.totalSeconds / 60)} min</div>
          </div>
          <div style={{ padding: 14, borderRadius: 12, background: 'rgba(255,255,255,0.06)' }}>
            <div style={{ fontSize: 11, opacity: 0.65 }}>Total Plays</div>
            <div style={{ fontSize: 22, fontWeight: 800, marginTop: 2 }}>{totalPlays}</div>
          </div>
          <div style={{ padding: 14, borderRadius: 12, background: 'rgba(255,255,255,0.06)' }}>
            <div style={{ fontSize: 11, opacity: 0.65 }}>Daily Streak</div>
            <div style={{ fontSize: 22, fontWeight: 800, marginTop: 2 }}>{streak}d</div>
          </div>
        </div>

        {topTrackTitle && (
          <div style={{ padding: '10px 14px', borderRadius: 12, background: 'rgba(255,255,255,0.05)', marginBottom: 14 }}>
            <span style={{ fontSize: 11, opacity: 0.65 }}>TOP TRACK: </span>
            <strong style={{ fontSize: 13 }}>{topTrackTitle}</strong>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
          <div style={{ padding: 12, borderRadius: 12, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}>
            <div style={{ fontSize: 11, fontWeight: 700, opacity: 0.65, marginBottom: 8 }}>TOP ARTISTS</div>
            {topArtists.length === 0 ? (
              <div style={{ fontSize: 12, opacity: 0.5 }}>Play some music to populate this list.</div>
            ) : (
              topArtists.map(([name, info], i) => (
                <div key={name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 5 }}>
                  <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{i + 1}. {name}</span>
                  <span style={{ opacity: 0.6, marginLeft: 8 }}>{info.plays}</span>
                </div>
              ))
            )}
          </div>
          <div style={{ padding: 12, borderRadius: 12, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}>
            <div style={{ fontSize: 11, fontWeight: 700, opacity: 0.65, marginBottom: 8 }}>TOP ALBUMS</div>
            {topAlbums.length === 0 ? (
              <div style={{ fontSize: 12, opacity: 0.5 }}>No album stats yet.</div>
            ) : (
              topAlbums.map(([name, info], i) => (
                <div key={name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 5 }}>
                  <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{i + 1}. {name}</span>
                  <span style={{ opacity: 0.6, marginLeft: 8 }}>{info.plays}</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div style={{ padding: 12, borderRadius: 12, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)', marginBottom: 16 }}>
          <div style={{ fontSize: 11, fontWeight: 700, opacity: 0.65, marginBottom: 8 }}>TIME-OF-DAY HEATMAP (24H)</div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 58 }}>
            {log.hours.map((v, h) => (
              <div
                key={h}
                title={`${h}:00 — ${v} play${v === 1 ? '' : 's'}`}
                style={{
                  flex: 1,
                  height: `${Math.max(10, (v / maxHr) * 100)}%`,
                  borderRadius: 4,
                  background: v > 0 ? 'var(--accent, #ff7b24)' : 'rgba(255,255,255,0.12)',
                  opacity: v > 0 ? 0.35 + (v / maxHr) * 0.65 : 1,
                }}
              />
            ))}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, opacity: 0.45, marginTop: 4 }}>
            <span>12 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span><span>11 PM</span>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, opacity: 0.85, cursor: 'pointer' }}>
            <input type="checkbox" checked={autoShow} onChange={(e) => onToggleAutoShow(e.target.checked)} />
            Show automatically on startup
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="top-pill active" onClick={() => exportWrappedCard(log, totalPlays)}>
              Save Recap Card (.png)
            </button>
            <button className="top-pill" onClick={onClose}>Close</button>
          </div>
        </div>
      </div>
    </div>
  )
}

export type DownloadJob = {
  id: string
  title: string
  artist: string
  q: string
  videoId?: string
  format: 'm4a' | 'mp3' | 'opus'
  status: 'downloading' | 'done' | 'error' | 'canceled'
  progress: number
  file?: string
  error?: string
}

export type PartyStatus = {
  hosting: boolean
  port?: number
  roomCode?: string
  url?: string
  localUrl?: string
  listeners?: number
  error?: string
}
