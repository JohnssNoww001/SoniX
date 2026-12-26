import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion, useSpring } from 'framer-motion'
import LiquidGlass from 'liquid-glass-react'
import './App.css'
import {
  buildSmartPlaylists,
  canDecodeWaveform,
  detectSilenceBounds,
  exportM3u,
  findDuplicateGroups,
  groupByAlbum,
  groupByArtist,
  loadTrims,
  matchEntryToLocal,
  parsePlaylistText,
  saveTrims,
  WaveformBar,
  type TrackGroup,
  type TrackTrim,
} from './phase2'
import {
  loadWrappedLog,
  recordWrappedPlay,
  saveWrappedLog,
  WrappedModal,
  type DownloadJob,
  type PartyStatus,
  type WrappedLog,
} from './phase3'
import { OpeningSplash } from './OpeningSplash'

const APP_VERSION = '1.1.1'
const LS_WHATS_NEW_SEEN = 'sonix-whats-new-seen-version'
const DEFAULT_GH_REPO = 'JohnssNoww001/SoniX'

function isVersionNewer(candidate: string, current: string) {
  const parse = (version: string) =>
    version.replace(/^v/i, '').split('.').map((part) => Number.parseInt(part, 10))
  const candidateParts = parse(candidate)
  const currentParts = parse(current)
  if (candidateParts.some((part) => !Number.isInteger(part))) return false

  for (let i = 0; i < Math.max(candidateParts.length, currentParts.length); i++) {
    const candidatePart = candidateParts[i] ?? 0
    const currentPart = currentParts[i] ?? 0
    if (candidatePart !== currentPart) return candidatePart > currentPart
  }
  return false
}

// ── SVG Icons for high-end glowing transport & queue controls ──
const PlayIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d="M8.25 5.65v12.7a.75.75 0 0 0 1.15.64l9.5-6.35a.76.76 0 0 0 0-1.28L9.4 5.01a.75.75 0 0 0-1.15.64Z" />
  </svg>
)

const PauseIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <rect x="7" y="5" width="3.7" height="14" rx="1.2" />
    <rect x="13.3" y="5" width="3.7" height="14" rx="1.2" />
  </svg>
)

const PrevIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M19 5.5v13L9.5 12 19 5.5Z" fill="currentColor" stroke="none" />
    <path d="M5 5.5v13" strokeWidth="2" />
  </svg>
)

const NextIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 5.5v13l9.5-6.5L5 5.5Z" fill="currentColor" stroke="none" />
    <path d="M19 5.5v13" strokeWidth="2" />
  </svg>
)

const ShuffleIcon = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="16 3 21 3 21 8" />
    <line x1="4" y1="20" x2="21" y2="3" />
    <polyline points="21 16 21 21 16 21" />
    <line x1="15" y1="15" x2="21" y2="21" />
    <line x1="4" y1="4" x2="9" y2="9" />
  </svg>
)

const RepeatIcon = ({ mode = 'off', size = 15 }: { mode?: 'off' | 'all' | 'one'; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ position: 'relative' }}>
    <polyline points="17 1 21 5 17 9" />
    <path d="M3 11V9a4 4 0 0 1 4-4h14" />
    <polyline points="7 23 3 19 7 15" />
    <path d="M21 13v2a4 4 0 0 1-4 4H3" />
    {mode === 'one' && (
      <text x="12" y="14" fontSize="8" fontWeight="bold" fill="currentColor" stroke="none" textAnchor="middle">1</text>
    )}
  </svg>
)

type IconName =
  | 'x' | 'search' | 'more' | 'heart' | 'pin' | 'gear' | 'min' | 'max' | 'folder' | 'download'
  | 'upload' | 'trash' | 'edit' | 'plus' | 'chevron-down' | 'chevron-up' | 'chevron-left'
  | 'chevron-right' | 'copy' | 'check' | 'chat' | 'panel' | 'volume' | 'mute' | 'clock'
  | 'sliders' | 'note' | 'refresh' | 'play' | 'radio' | 'timer' | 'library' | 'list'
  | 'save' | 'grip' | 'eye' | 'zap' | 'wave' | 'mic' | 'sparkles' | 'bell' | 'tray'
  | 'gamepad' | 'palette' | 'disc' | 'help' | 'globe' | 'monitor' | 'layers'

const ICON_PATHS: Record<IconName, React.ReactNode> = {
  x: <><line x1="6" y1="6" x2="18" y2="18" /><line x1="18" y1="6" x2="6" y2="18" /></>,
  search: <><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></>,
  more: <><circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" /></>,
  heart: <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78Z" />,
  pin: <><path d="M12 17v5" /><path d="M9 10.8V4h6v6.8l2 2.2H7z" /><line x1="9" y1="14" x2="15" y2="14" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></>,
  min: <line x1="5" y1="12" x2="19" y2="12" />,
  max: <rect x="5" y="5" width="14" height="14" rx="2" />,
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  download: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></>,
  upload: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></>,
  trash: <><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /></>,
  edit: <><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z" /></>,
  plus: <><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></>,
  'chevron-down': <polyline points="6 9 12 15 18 9" />,
  'chevron-up': <polyline points="18 15 12 9 6 15" />,
  'chevron-left': <polyline points="15 18 9 12 15 6" />,
  'chevron-right': <polyline points="9 18 15 12 9 6" />,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>,
  check: <polyline points="20 6 9 17 4 12" />,
  chat: <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
  panel: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><line x1="9" y1="4" x2="9" y2="20" /></>,
  volume: <><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M19 5a10 10 0 0 1 0 14" /></>,
  mute: <><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><line x1="22" y1="9" x2="16" y2="15" /><line x1="16" y1="9" x2="22" y2="15" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><polyline points="12 7 12 12 15 14" /></>,
  sliders: <><line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" /><line x1="12" y1="21" x2="12" y2="12" /><line x1="12" y1="8" x2="12" y2="3" /><line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" /><line x1="1" y1="14" x2="7" y2="14" /><line x1="9" y1="8" x2="15" y2="8" /><line x1="17" y1="16" x2="23" y2="16" /></>,
  note: <><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></>,
  refresh: <><polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" /></>,
  play: <polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none" />,
  radio: <><circle cx="12" cy="12" r="2" /><path d="M16.2 7.8a6 6 0 0 1 0 8.4" /><path d="M7.8 16.2a6 6 0 0 1 0-8.4" /><path d="M19.1 4.9a10 10 0 0 1 0 14.2" /><path d="M4.9 19.1a10 10 0 0 1 0-14.2" /></>,
  timer: <><circle cx="12" cy="12" r="9" /><polyline points="12 7 12 12 15 14" /></>,
  library: <><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></>,
  list: <><line x1="8" y1="6" x2="21" y2="6" /><line x1="8" y1="12" x2="21" y2="12" /><line x1="8" y1="18" x2="21" y2="18" /><circle cx="4" cy="6" r="1" fill="currentColor" /><circle cx="4" cy="12" r="1" fill="currentColor" /><circle cx="4" cy="18" r="1" fill="currentColor" /></>,
  save: <><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" /><polyline points="17 21 17 13 7 13 7 21" /><polyline points="7 3 7 8 15 8" /></>,
  grip: <><circle cx="9" cy="6" r="1.2" fill="currentColor" stroke="none" /><circle cx="15" cy="6" r="1.2" fill="currentColor" stroke="none" /><circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none" /><circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none" /><circle cx="9" cy="18" r="1.2" fill="currentColor" stroke="none" /><circle cx="15" cy="18" r="1.2" fill="currentColor" stroke="none" /></>,
  eye: <><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" /><circle cx="12" cy="12" r="3" /></>,
  zap: <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />,
  wave: <path d="M2 12h2l2.2-6 3 12 3-9 2.8 6 1.8-3H22" />,
  mic: <><rect x="9" y="2" width="6" height="11" rx="3" /><path d="M5 10a7 7 0 0 0 14 0" /><line x1="12" y1="17" x2="12" y2="21" /><line x1="8" y1="21" x2="16" y2="21" /></>,
  sparkles: <><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></>,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></>,
  tray: <><polyline points="21 8 21 21 3 21 3 8" /><rect x="1" y="3" width="22" height="5" rx="1" /><line x1="10" y1="12" x2="14" y2="12" /></>,
  gamepad: <><line x1="6" y1="12" x2="10" y2="12" /><line x1="8" y1="10" x2="8" y2="14" /><line x1="15" y1="13" x2="15.01" y2="13" /><line x1="18" y1="11" x2="18.01" y2="11" /><rect x="2" y="6" width="20" height="12" rx="5" /></>,
  palette: <><path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-.9 2-1.8 0-1.2-.9-1.6-.9-2.6 0-.9.7-1.6 1.9-1.6H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8z" /><circle cx="7.5" cy="11" r="1.1" fill="currentColor" stroke="none" /><circle cx="10.5" cy="7.5" r="1.1" fill="currentColor" stroke="none" /><circle cx="15" cy="8.5" r="1.1" fill="currentColor" stroke="none" /></>,
  disc: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.5" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.2-3 4" /><circle cx="12" cy="17.5" r="0.9" fill="currentColor" stroke="none" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><line x1="3" y1="12" x2="21" y2="12" /><path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>,
  monitor: <><rect x="2.5" y="4" width="19" height="13" rx="2.5" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" /></>,
  layers: <><polygon points="12 2 2 7.5 12 13 22 7.5 12 2" /><polyline points="2 12.5 12 18 22 12.5" /><polyline points="2 17 12 22.5 22 17" /></>,
}

const Icon = ({ name, size = 15, filled = false, className }: { name: IconName; size?: number; filled?: boolean; className?: string }) => {
  const isHeart = name === 'heart'
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={isHeart && filled ? 'currentColor' : 'none'}
      stroke={isHeart && filled ? 'none' : 'currentColor'}
      strokeWidth={isHeart ? 1.8 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {ICON_PATHS[name]}
    </svg>
  )
}

type LiquidMotionProps = {
  children: React.ReactNode
  className?: string
  anchor?: 'center' | 'bottom'
  stiffness?: number
  damping?: number
  mass?: number
  squash?: number
  maxStretch?: number
  magnetDistance?: number
}

function LiquidMotion({
  children,
  className = '',
  anchor = 'center',
  stiffness = 340,
  damping = 18,
  mass = 0.75,
  squash = 0.12,
  maxStretch = 0.055,
  magnetDistance = 3,
}: LiquidMotionProps) {
  const reducedMotion = useReducedMotion()
  const springConfig = useMemo(() => ({ stiffness, damping, mass }), [stiffness, damping, mass])
  const x = useSpring(0, springConfig)
  const y = useSpring(0, springConfig)
  const scaleX = useSpring(1, springConfig)
  const scaleY = useSpring(1, springConfig)
  const pressed = useRef(false)

  const release = (resetPosition: boolean) => {
    pressed.current = false
    scaleX.set(1)
    scaleY.set(1)
    if (resetPosition) {
      x.set(0)
      y.set(0)
    }
  }

  return (
    <motion.div
      className={`liquid-motion liquid-glass${className ? ` ${className}` : ''}`}
      style={{
        x,
        y,
        scaleX,
        scaleY,
        transformOrigin: anchor === 'bottom' ? '50% 100%' : '50% 50%',
      }}
      onPointerDown={(event) => {
        if (reducedMotion || event.button !== 0) return
        pressed.current = true
        scaleX.set(1 + squash)
        scaleY.set(1 - squash * 1.17)
      }}
      onPointerMove={(event) => {
        if (reducedMotion) return
        const bounds = event.currentTarget.getBoundingClientRect()
        const anchorX = bounds.left + bounds.width / 2
        const anchorY = anchor === 'bottom' ? bounds.bottom : bounds.top + bounds.height / 2
        x.set(Math.max(-magnetDistance, Math.min(magnetDistance, (event.clientX - anchorX) * 0.12)))
        y.set(Math.max(-magnetDistance, Math.min(magnetDistance, (event.clientY - anchorY) * 0.12)))

        const stretch = Math.min(maxStretch, Math.hypot(event.movementX, event.movementY) / 180)
        const horizontal = Math.abs(event.movementX) >= Math.abs(event.movementY)
        const baseX = pressed.current ? 1 + squash : 1
        const baseY = pressed.current ? 1 - squash * 1.17 : 1
        scaleX.set(baseX * (horizontal ? 1 + stretch : 1 - stretch * 0.45))
        scaleY.set(baseY * (horizontal ? 1 - stretch * 0.45 : 1 + stretch))
      }}
      onPointerUp={() => release(false)}
      onPointerCancel={() => release(true)}
      onPointerLeave={() => release(true)}
    >
      {children}
    </motion.div>
  )
}

function PillScrubber({ progress, onSeek }: { progress: number; onSeek: (ratio: number) => void }) {
  const reducedMotion = useReducedMotion()
  const trackRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [dragStretch, setDragStretch] = useState(0)

  const seekAt = (clientX: number) => {
    const track = trackRef.current
    if (!track) return
    const bounds = track.getBoundingClientRect()
    if (bounds.width <= 0) return
    onSeek(Math.max(0, Math.min(1, (clientX - bounds.left) / bounds.width)))
  }

  return (
    <div
      ref={trackRef}
      className={`pill-scrubber-track${dragging ? ' is-dragging' : ''}`}
      role="slider"
      tabIndex={0}
      aria-label="Playback position"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        setDragging(true)
        setDragStretch(0.08)
        seekAt(event.clientX)
      }}
      onPointerMove={(event) => {
        if (dragging) {
          seekAt(event.clientX)
          setDragStretch(Math.min(0.14, Math.abs(event.movementX) / 90))
        }
      }}
      onPointerUp={(event) => {
        seekAt(event.clientX)
        setDragging(false)
        setDragStretch(0)
      }}
      onPointerCancel={() => {
        setDragging(false)
        setDragStretch(0)
      }}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
          event.preventDefault()
          onSeek(Math.min(1, progress + 0.01))
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
          event.preventDefault()
          onSeek(Math.max(0, progress - 0.01))
        } else if (event.key === 'Home') {
          event.preventDefault()
          onSeek(0)
        } else if (event.key === 'End') {
          event.preventDefault()
          onSeek(1)
        }
      }}
      title="Drag or click to seek"
    >
      <div className="pill-scrubber-fill" style={{ width: `${progress * 100}%` }} />
      <span className="pill-scrubber-thumb-anchor" style={{ left: `${progress * 100}%` }}>
        <motion.span
          className="pill-scrubber-thumb"
          animate={{
            scaleX: !reducedMotion && dragging ? 1.12 + dragStretch : 1,
            scaleY: !reducedMotion && dragging ? 0.94 : 1,
          }}
          transition={{ type: 'spring', stiffness: 340, damping: 18, mass: 0.75 }}
          style={{ opacity: hovered || dragging ? 1 : 0 }}
        />
      </span>
    </div>
  )
}

// Eight-dot loading spinner (adapted from the Uiverse "dot-spinner", recolored to the active accent)
const DotSpinner = ({ size = 26, className = '' }: { size?: number; className?: string }) => (
  <span
    className={'dot-spinner' + (className ? ' ' + className : '')}
    style={{ '--uib-size': `${size}px` } as React.CSSProperties}
    role="status"
    aria-label="Loading"
  >
    {Array.from({ length: 8 }).map((_, i) => (
      <span className="dot-spinner__dot" key={i} />
    ))}
  </span>
)


// A-B loop transport button (shared by every theme's transport bar)
const AbLoopButton = ({ abLoop, onCycle }: { abLoop: { a: number | null; b: number | null }; onCycle: () => void }) => (
  <button
    className={'ib-ctl queue-mode-btn' + (abLoop.b !== null ? ' active' : abLoop.a !== null ? ' half-active' : '')}
    onClick={onCycle}
    title={
      abLoop.a === null
        ? 'A-B Loop: click to set the loop start (A)'
        : abLoop.b === null
          ? 'A-B Loop: click at the loop end (B)'
          : `A-B Loop: ${fmtPad(abLoop.a)} → ${fmtPad(abLoop.b)} (click to clear)`
    }
  >
    <span className="ab-tag">A·B</span>
  </button>
)

// Liquid-glass dock (themes 1/6/8): wraps the player pill in real edge-refraction glass with a
// blurred album-art backdrop. The library hardcodes a floating centered placement, so the dock
// cancels its -50% offset with `translate: 50%` (see CSS) and takes its size from the pill.
// liquid-glass-react only re-measures on window resize, so the dock re-mounts it whenever the
// pill's measured width changes (song titles change the width).
const GlassDock = ({
  bend,
  bounce,
  blur,
  art,
  children,
}: {
  bend: number
  bounce: number
  blur: number
  art: string
  children: React.ReactNode
}) => {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  const key = Math.round(w / 2)
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const glass = el.querySelector<HTMLElement>(':scope > .lg-dock-shell > .glass')
    if (!glass) return
    const ro = new ResizeObserver((entries) => {
      const cw = entries[0]?.contentRect.width ?? 0
      if (cw > 0) setW((p) => (Math.abs(p - cw) > 1 ? cw : p))
    })
    ro.observe(glass)
    return () => ro.disconnect()
  }, [key])
  return (
    <div className="lg-dock" ref={wrapRef} style={{ '--gb': bounce, '--gblur': `${8 + blur * 40}px` } as React.CSSProperties}>
      <div
        className="lg-dock-art"
        style={{ backgroundImage: art ? `url("${art}")` : undefined, opacity: art ? undefined : 0.3 }}
      />
      <LiquidGlass
        key={key}
        className="lg-dock-shell"
        mode="prominent"
        displacementScale={bend}
        blurAmount={0.1}
        saturation={125}
        aberrationIntensity={2}
        elasticity={0.15}
        cornerRadius={999}
        padding="0"
        style={{ position: 'relative', top: 'auto', left: 'auto' }}
      >
        {children}
      </LiquidGlass>
    </div>
  )
}

type Track = {
  id: string
  videoId?: string
  title: string
  artist: string
  album: string
  art: string
  src: string
  vidSrc: string
  dur: number
}
type Line = { t: number; text: string; words?: { t: number; text: string }[] }
type ThemeId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9
type DspPreset = 'normal' | 'phonk' | 'slowed' | 'nightcore' | 'vocal'
type Playlist = { id: string; name: string; tracks: Track[] }
type StylePreset = { id: string; name: string; accent: string; glowK: number; clockFont: string }
type StyleState = { accent: string; glowK: number; clockFont: string; presets: StylePreset[] }
type RowMenuSource = 'queue' | 'library' | 'favorites' | 'playlist'
type RowMenuState = { x: number; y: number; track: Track; source: RowMenuSource; playlistId?: string }
type RowDragState = { list: string; from: number; over: number }
type MediaCommand = 'toggle' | 'next' | 'prev' | 'volup' | 'voldown'
type Mood = { key: string; name: string; accent: string; text: string; fg: string }
type OverlayState = {
  title: string
  artist: string
  album: string
  art: string
  lyric: string
  playing: boolean
  position: number
  duration: number
  accent: string
}
type LastFmStatus = { configured: boolean; connected: boolean; username: string }
type TrayPlaybackState = {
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
  | { action: 'seek' | 'volume'; value: number }

const EQ_BANDS = [
  { label: '60 Hz', frequency: 60 },
  { label: '250 Hz', frequency: 250 },
  { label: '1 kHz', frequency: 1000 },
  { label: '4 kHz', frequency: 4000 },
  { label: '12 kHz', frequency: 12000 },
]

const DEFAULT_ALBUM_ART = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
    <defs>
      <radialGradient id="vbg" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#2a2220"/>
        <stop offset="45%" stop-color="#141010"/>
        <stop offset="85%" stop-color="#0a0808"/>
        <stop offset="100%" stop-color="#040404"/>
      </radialGradient>
      <radialGradient id="centerGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#ff7a18" stop-opacity="0.9"/>
        <stop offset="100%" stop-color="#9a2400" stop-opacity="0.3"/>
      </radialGradient>
    </defs>
    <rect width="400" height="400" fill="url(#vbg)"/>
    <circle cx="200" cy="200" r="176" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="2"/>
    <circle cx="200" cy="200" r="144" fill="none" stroke="rgba(255,255,255,0.04)" stroke-width="1.5"/>
    <circle cx="200" cy="200" r="112" fill="none" stroke="rgba(255,255,255,0.05)" stroke-width="1.5"/>
    <circle cx="200" cy="200" r="80" fill="none" stroke="rgba(255,255,255,0.03)" stroke-width="1.5"/>
    <circle cx="200" cy="200" r="54" fill="url(#centerGlow)"/>
    <circle cx="200" cy="200" r="18" fill="#0d0b0a"/>
    <circle cx="200" cy="200" r="5" fill="#ffffff" fill-opacity="0.9"/>
  </svg>`
)}`

const FALLBACK_ART = DEFAULT_ALBUM_ART

// YouTube's hqdefault / sddefault thumbnails are 4:3 with black bars baked in.
// The 16:9 versions (hq720, maxresdefault, mqdefault) have no bars, so when the card
// crops them to a square you only see the real artwork.
const YT_THUMB_RE = /^https?:\/\/i\.ytimg\.com\/vi(?:_webp)?\/([\w-]{6,})\/(?:default|mqdefault|hqdefault|sddefault|maxresdefault|hq720|[0-3])\.(?:jpg|webp)/i

function ytThumb(id: string, kind: 'hq720' | 'maxresdefault' | 'mqdefault'): string {
  return `https://i.ytimg.com/vi/${id}/${kind}.jpg`
}

function getArtworkUrl(t?: Track | null): string {
  if (!t) return DEFAULT_ALBUM_ART
  if (t.art && typeof t.art === 'string' && t.art.trim().length > 0) {
    const m = t.art.match(YT_THUMB_RE)
    return m ? ytThumb(m[1], 'hq720') : t.art
  }
  if (t.videoId) return ytThumb(t.videoId, 'hq720')
  return DEFAULT_ALBUM_ART
}

function handleImageFallback(e: React.SyntheticEvent<HTMLImageElement>, t?: Track | null) {
  const img = e.currentTarget
  const step = Number(img.dataset.fbStep || 0)
  const id = t?.videoId || img.src.match(YT_THUMB_RE)?.[1]

  if (step === 0 && id) {
    img.dataset.fbStep = '1'
    img.src = ytThumb(id, 'maxresdefault')
    return
  }
  if (step <= 1 && id) {
    img.dataset.fbStep = '2'
    img.src = ytThumb(id, 'mqdefault')
    return
  }
  if (step <= 2) {
    img.dataset.fbStep = '3'
    img.src = DEFAULT_ALBUM_ART
    return
  }
}

const THEMES: Record<
  ThemeId,
  { name: string; accent: string; text: string; fg: string; clockStyle: string; lyricStyle: string }
> = {
  1: {
    name: 'Theme 1 · Coverflow Pill',
    accent: '#ff7b24',
    text: '#ffae66',
    fg: '#0d0907',
    clockStyle: 'clock-style-1',
    lyricStyle: 'lyric-style-1',
  },
  2: {
    name: 'Theme 2 · Curved Arc Stage',
    accent: '#ff642e',
    text: '#ff9e75',
    fg: '#0d0907',
    clockStyle: 'clock-style-2',
    lyricStyle: 'lyric-style-2',
  },
  3: {
    name: 'Theme 3 · Radial Turntable',
    accent: '#e8836b',
    text: '#ffb49e',
    fg: '#0d0907',
    clockStyle: 'clock-style-3',
    lyricStyle: 'lyric-style-3',
  },
  4: {
    name: 'Theme 4 · Corner Drawer',
    accent: '#d97356',
    text: '#f4a488',
    fg: '#0d0907',
    clockStyle: 'clock-style-4',
    lyricStyle: 'lyric-style-4',
  },
  5: {
    name: 'Theme 5 · Vinyl Sleeve Studio',
    accent: '#f59e0b',
    text: '#fde68a',
    fg: '#0d0907',
    clockStyle: 'clock-style-5',
    lyricStyle: 'lyric-style-5',
  },
  6: {
    name: 'Theme 6 · Neon Cyber Deck',
    accent: '#00f0ff',
    text: '#a5f3fc',
    fg: '#05080a',
    clockStyle: 'clock-style-6',
    lyricStyle: 'lyric-style-6',
  },
  7: {
    name: 'Theme 7 · Editorial Split Stage',
    accent: '#ec4899',
    text: '#fbcfe8',
    fg: '#0d0907',
    clockStyle: 'clock-style-7',
    lyricStyle: 'lyric-style-7',
  },
  8: {
    name: 'Theme 8 · Floating Bento Grid',
    accent: '#a78bfa',
    text: '#ddd6fe',
    fg: '#0d0907',
    clockStyle: 'clock-style-8',
    lyricStyle: 'lyric-style-8',
  },
  9: {
    name: 'Theme 9 · Cinema Zen Mode',
    accent: '#10b981',
    text: '#a7f3d0',
    fg: '#050907',
    clockStyle: 'clock-style-9',
    lyricStyle: 'lyric-style-9',
  },
}

const EMBERS = Array.from({ length: 28 }, (_, i) => {
  const edge = i % 4
  const pos = ((i * 17) % 94) + 3
  return {
    id: i,
    left: edge === 2 ? `${(i % 3) * 0.6}%` : edge === 3 ? `${99.2 - (i % 3) * 0.5}%` : `${pos}%`,
    top: edge === 0 ? `${98.2 - (i % 3) * 0.7}%` : edge === 1 ? `${0.8 + (i % 3) * 0.6}%` : `${pos}%`,
    size: 2 + (i % 4),
    dur: 2.6 + (i % 5) * 0.7,
    delay: (i % 7) * 0.4,
  }
})

const enc = encodeURIComponent

function mapRawToTrack(v: any): Track {
  const searchQ = `${v.artist} - ${v.title}`
  return {
    id: v.id,
    videoId: v.videoId,
    title: v.title,
    artist: v.artist,
    album: v.album || 'YouTube Music',
    art: v.art,
    src: v.videoId
      ? `http://127.0.0.1:45678/yt?id=${v.videoId}&dur=${v.dur || 0}`
      : `http://127.0.0.1:45678/yt?q=${enc(searchQ)}&dur=${v.dur || 0}`,
    vidSrc: `http://127.0.0.1:45678/yt?q=${enc(searchQ)}&type=video`,
    dur: v.dur || 200,
  }
}

async function searchCatalog(q: string): Promise<Track[]> {
  const cleanQ = q.trim()
  if (!cleanQ) return []

  const [ytmTracks, itunesTracks] = await Promise.all([
    fetch(`http://127.0.0.1:45678/ytsearch?q=${enc(cleanQ)}`)
      .then((r) => r.json())
      .then((list) => (Array.isArray(list) ? list : []).map(mapRawToTrack))
      .catch(() => [] as Track[]),

    fetch(`https://itunes.apple.com/search?term=${enc(cleanQ)}&media=music&entity=song&limit=25`)
      .then((r) => r.json())
      .then((j) =>
        (j.results || [])
          .filter((x: any) => x.trackName && x.artistName)
          .map((x: any) => {
            const dur = Math.round((x.trackTimeMillis ?? 0) / 1000)
            const searchQ = `${x.artistName} - ${x.trackName}`
            return {
              id: `it-${x.trackId}`,
              title: x.trackName,
              artist: x.artistName,
              album: x.collectionName || x.trackName,
              art: (x.artworkUrl100 || '').replace('100x100', '600x600'),
              src: `http://127.0.0.1:45678/yt?q=${enc(searchQ)}&dur=${dur}`,
              vidSrc: `http://127.0.0.1:45678/yt?q=${enc(searchQ)}&type=video`,
              dur,
            }
          })
      )
      .catch(() => [] as Track[]),
  ])

  const merged: Track[] = []
  const seen = new Set<string>()

  for (const t of [...ytmTracks, ...itunesTracks]) {
    const key = `${t.title.toLowerCase().trim()}|${t.artist.toLowerCase().trim()}`
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(t)
    if (merged.length >= 45) break
  }

  return merged
}

function extractCoverColor(
  imgUrl: string
): Promise<{ accent: string; text: string; fg: string } | null> {
  return new Promise((resolve) => {
    if (!imgUrl) return resolve(null)
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = 24
        canvas.height = 24
        const ctx = canvas.getContext('2d')
        if (!ctx) return resolve(null)
        ctx.drawImage(img, 0, 0, 24, 24)
        const data = ctx.getImageData(0, 0, 24, 24).data

        let bestR = 232,
          bestG = 131,
          bestB = 107,
          bestScore = -1
        for (let i = 0; i < data.length; i += 16) {
          const r = data[i],
            g = data[i + 1],
            b = data[i + 2]
          const max = Math.max(r, g, b),
            min = Math.min(r, g, b)
          const lum = (max + min) / 2
          const sat = max === min ? 0 : (max - min) / (255 - Math.abs(2 * lum - 255))
          if (lum > 45 && lum < 215) {
            const score = sat * 1.5 + (r > b ? 0.25 : 0)
            if (score > bestScore) {
              bestScore = score
              bestR = r
              bestG = g
              bestB = b
            }
          }
        }
        const boost = (v: number) => Math.min(255, Math.round(v * 1.15 + 18))
        const r = boost(bestR),
          g = boost(bestG),
          b = boost(bestB)
        const accent = `rgb(${r}, ${g}, ${b})`
        const text = `rgb(${Math.min(255, r + 45)}, ${Math.min(255, g + 45)}, ${Math.min(255, b + 45)})`
        const perceivedLum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
        const fg = perceivedLum > 0.42 ? '#0d0907' : '#ffffff'

        resolve({ accent, text, fg })
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = imgUrl
  })
}

function parseLrc(s: string): Line[] {
  const out: Line[] = []
  for (const raw of s.split(/\r?\n/)) {
    const row = raw.trim()
    if (!row) continue
    const stamps = [...row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)]
    if (!stamps.length) continue
    const body = row.replace(/\[(\d+):(\d+(?:\.\d+)?)\]/g, '').trim()
    if (!body) continue
    // Optional enhanced-LRC word timings: <mm:ss.xx>word
    const words: { t: number; text: string }[] = []
    if (/<\d+:\d+(?:\.\d+)?>/.test(body)) {
      const re = /<(\d+):(\d+(?:\.\d+)?)>([^<]*)/g
      let m: RegExpExecArray | null
      while ((m = re.exec(body))) {
        const w = m[3].trim()
        if (w) words.push({ t: Number(m[1]) * 60 + Number(m[2]), text: w })
      }
    }
    const plain = body.replace(/<\d+:\d+(?:\.\d+)?>/g, '').replace(/\s+/g, ' ').trim()
    if (!plain) continue
    for (const st of stamps) {
      const t = Number(st[1]) * 60 + Number(st[2])
      out.push(words.length ? { t, text: plain, words } : { t, text: plain })
    }
  }
  out.sort((a, b) => a.t - b.t)
  return out
}

function cleanForLyrics(s: string): string {
  return s
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/\b(feat\.?|ft\.?|featuring)\b.*$/i, '')
    .replace(/[-–—].*?(remix|version|edit|live|remaster).*$/i, '')
    .replace(/[^\w\s']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

async function getLyricsVersions(t: Track): Promise<Line[][]> {
  const cleanTitle = cleanForLyrics(t.title) || t.title
  const primaryArtist = cleanForLyrics(t.artist.split(',')[0].split('&')[0]) || t.artist

  const urls = [
    `https://lrclib.net/api/search?track_name=${enc(cleanTitle)}&artist_name=${enc(primaryArtist)}`,
    `https://lrclib.net/api/search?q=${enc(primaryArtist + ' ' + cleanTitle)}`,
  ]

  const candidates: { score: number; lines: Line[] }[] = []
  const seen = new Set<string>()

  for (const u of urls) {
    try {
      const res = await fetch(u)
      if (!res.ok) continue
      const j = await res.json()
      if (!Array.isArray(j)) continue

      for (const c of j) {
        if (!c.syncedLyrics) continue
        const parsed = parseLrc(c.syncedLyrics)
        if (!parsed.length) continue
        const sig = parsed.slice(0, 3).map((l) => l.text).join('|')
        if (seen.has(sig)) continue
        seen.add(sig)

        const durDiff = t.dur > 40 ? Math.abs((c.duration ?? 0) - t.dur) : 0
        const artistMatch =
          (c.artistName || '').toLowerCase().includes(primaryArtist.toLowerCase()) ||
          primaryArtist.toLowerCase().includes((c.artistName || '').toLowerCase())
        const score = durDiff + (artistMatch ? 0 : 15)
        candidates.push({ score, lines: parsed })
      }
      if (candidates.length >= 4) break
    } catch {}
  }

  candidates.sort((a, b) => a.score - b.score)
  return candidates.map((c) => c.lines)
}

function fmt(s: number) {
  if (!Number.isFinite(s) || s < 0) return '0:00'
  const m = Math.floor(s / 60)
  const r = Math.floor(s % 60)
  return `${m}:${r.toString().padStart(2, '0')}`
}

function fmtPad(s: number) {
  if (!Number.isFinite(s) || s < 0) return '00:00'
  const m = Math.floor(s / 60)
  const r = Math.floor(s % 60)
  return `${m.toString().padStart(2, '0')}:${r.toString().padStart(2, '0')}`
}

function ChalkGlitchBackdrop({ activeLine, prevText }: { activeLine: number; prevText?: string }) {
  const mode = Math.max(0, activeLine) % 3
  const dynamicWords = prevText ? prevText.toUpperCase() : null
  return (
    <motion.div
      key={`${mode}-${dynamicWords || 'static'}`}
      className="chalk-backdrop-layer"
      initial={{ opacity: 0, scale: 0.94, x: -6 }}
      animate={{ opacity: 1, scale: 1, x: 0 }}
      transition={{ duration: 0.35 }}
    >
      {mode === 0 && (
        <div className="chalk-sketch-wrap">
          <div className="chalk-sketch-words">
            {dynamicWords || (
              <>
                WHEREVER<br />YOU GO<br />DO NOT<br />LOOK BACK
              </>
            )}
          </div>
          <svg className="chalk-sketch-svg" viewBox="0 0 280 90">
            <path d="M 8 48 Q 35 5, 62 48 T 116 48 T 170 48 T 224 48" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M 10 68 L 245 63 M 22 76 L 195 79" fill="none" stroke="currentColor" strokeWidth="1.4" />
          </svg>
        </div>
      )}
      {mode === 1 && (
        <div className="chalk-sketch-wrap">
          <div className="chalk-sketch-words big">{dynamicWords || 'WIDE AWAKE!!'}</div>
          <svg className="chalk-sketch-svg" viewBox="0 0 300 95">
            <path d="M 12 35 C 55 5, 75 85, 118 28 C 155 -8, 185 88, 235 22 C 260 8, 275 68, 292 30" fill="none" stroke="currentColor" strokeWidth="2.2" />
          </svg>
        </div>
      )}
      {mode === 2 && (
        <div className="chalk-sketch-wrap">
          <div className="chalk-sketch-words">
            {dynamicWords || (
              <>
                STAY CLOSE<br />STAY VERY LATE
              </>
            )}
          </div>
          <svg className="chalk-sketch-svg" viewBox="0 0 280 90">
            <path d="M 10 52 L 26 22 L 42 70 L 58 18 L 74 64 L 90 32 L 108 55 L 255 48" fill="none" stroke="currentColor" strokeWidth="1.8" />
          </svg>
        </div>
      )}
    </motion.div>
  )
}

function StageLyricPhrase({
  line,
  time,
  nextTime,
  themeId,
}: {
  line: Line
  time: number
  nextTime: number
  themeId: ThemeId
}) {
  const words = line.text.toUpperCase().split(/\s+/).filter(Boolean)
  const totalDur = Math.max(1.0, nextTime - line.t)

  let activeWords = words
  let phaseKey = 'full'
  let phaseStart = line.t
  let phaseDur = totalDur
  let splitAt = 0

  if (words.length > 4) {
    splitAt = Math.ceil(words.length / 2)
    const splitTime = line.t + totalDur * 0.48
    const showSecond = time >= splitTime
    activeWords = showSecond ? words.slice(splitAt) : words.slice(0, splitAt)
    phaseKey = showSecond ? 'b' : 'a'
    phaseStart = showSecond ? splitTime : line.t
    phaseDur = showSecond ? totalDur * 0.52 : totalDur * 0.48
  }

  const phaseProgress = Math.max(0, Math.min(1, (time - phaseStart) / Math.max(0.2, phaseDur)))
  const activeWordFloat = phaseProgress * activeWords.length

  const hasLead = activeWords.length >= 2
  const splitIdx = hasLead ? Math.min(2, activeWords.length - 1) : 0
  const topWords = hasLead ? activeWords.slice(0, splitIdx) : []
  const mainWords = hasLead ? activeWords.slice(splitIdx) : activeWords

  const timedWords = line.words && line.words.length === words.length ? line.words : null

  const renderKaraokeWord = (w: string, globalIdx: number) => {
    let wordFill: number
    if (timedWords) {
      const absIdx = (phaseKey === 'b' ? splitAt : 0) + globalIdx
      const timing = timedWords[absIdx]
      if (timing) {
        const nextTiming = timedWords[absIdx + 1]
        const endT = nextTiming ? nextTiming.t : Math.min(nextTime, timing.t + 0.7)
        wordFill = Math.max(0, Math.min(1, (time - timing.t) / Math.max(0.12, endT - timing.t)))
      } else {
        wordFill = Math.max(0, Math.min(1, activeWordFloat - globalIdx))
      }
    } else {
      wordFill = Math.max(0, Math.min(1, activeWordFloat - globalIdx))
    }
    const isSung = wordFill >= 0.95
    const isCurrent = wordFill > 0.05 && wordFill < 0.95
    return (
      <span
        key={globalIdx}
        className={'karaoke-word' + (isSung ? ' sung' : '') + (isCurrent ? ' active-word' : '')}
        style={{ '--w-fill': `${Math.round(wordFill * 100)}%` } as React.CSSProperties}
      >
        {w}{' '}
      </span>
    )
  }

  return (
    <motion.div
      key={`${line.t}-${phaseKey}`}
      className={`ib-lyric-stack lyric-theme-${themeId} glitch-burst`}
      initial={{ opacity: 0, y: 18, scale: 0.9, skewX: -8, filter: 'blur(6px)' }}
      animate={{ opacity: 1, y: 0, scale: 1, skewX: 0, filter: 'blur(0px)' }}
      exit={{ opacity: 0, y: -14, scale: 0.96, skewX: 6, filter: 'blur(5px)' }}
      transition={{ type: 'spring', stiffness: 290, damping: 22 }}
    >
      {topWords.length > 0 && (
        <div className="ib-lyric-lead glitch-text">
          {topWords.map((w, idx) => renderKaraokeWord(w, idx))}
        </div>
      )}
      <div className="ib-lyric-main glitch-text">
        {mainWords.map((w, idx) => renderKaraokeWord(w, splitIdx + idx))}
      </div>
    </motion.div>
  )
}

// ── localStorage helpers ──
const LS_LIKES = 'ibaila-likes'
const LS_LIKED_TRACKS = 'ibaila-liked-tracks'
const LS_PREFS = 'ibaila-prefs'
const LS_RECENTS = 'ibaila-recent-searches'

function loadLikes(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(LS_LIKES)
    return raw ? JSON.parse(raw) : {}
  } catch { return {} }
}

function loadLikedTracks(): Track[] {
  try {
    const raw = localStorage.getItem(LS_LIKED_TRACKS)
    return raw ? JSON.parse(raw) : []
  } catch { return [] }
}

function loadPrefs() {
  try {
    const raw = localStorage.getItem(LS_PREFS)
    return raw ? JSON.parse(raw) : {}
  } catch { return {} }
}

function loadRecents(): string[] {
  try {
    const raw = localStorage.getItem(LS_RECENTS)
    return raw ? JSON.parse(raw) : []
  } catch { return [] }
}

const savedPrefs = loadPrefs()

// ── Resume where you left off ──
const LS_RESUME = 'ibaila-resume'
type ResumeData = { track: Track; results: Track[]; focusIdx: number; time: number }

// ── New storage keys (all keep the ibaila- prefix so backups and existing data stay intact) ──
const LS_PLAYLISTS = 'ibaila-playlists'
const LS_STYLE = 'ibaila-style'
const LS_CUSTOM_LRC = 'ibaila-custom-lrc'
const LS_PLAY_STATS = 'ibaila-play-stats'

// ── Play history & counts. Snapshots keep enough of the Track to be replayable after a restart
// (lib and YouTube src are stable URLs; blob: URLs die with the session, so they are dropped). ──
type PlayStats = { plays: Record<string, { n: number; last: number }>; recent: Track[] }

function sanitizeSnapshot(t: Track): Track {
  const drop = (v?: string) => !!v && v.startsWith('blob:')
  const big = (v?: string) => !!v && v.length > 4096
  return {
    ...t,
    art: drop(t.art) || big(t.art) ? '' : t.art,
    src: drop(t.src) ? '' : t.src,
    vidSrc: drop(t.vidSrc) ? '' : t.vidSrc,
  }
}

function loadPlayStats(): PlayStats {
  try {
    const raw = localStorage.getItem(LS_PLAY_STATS)
    const s = raw ? JSON.parse(raw) : null
    const plays: PlayStats['plays'] = {}
    if (s && typeof s.plays === 'object' && s.plays) {
      for (const [id, e] of Object.entries<any>(s.plays)) {
        if (id && e && typeof e.n === 'number' && e.n > 0) plays[id] = { n: e.n, last: typeof e.last === 'number' ? e.last : 0 }
      }
    }
    const recent: Track[] = Array.isArray(s?.recent)
      ? s.recent
          .filter((t: any) => t && typeof t.id === 'string' && typeof t.title === 'string' && typeof t.src === 'string')
          .map((t: any) => sanitizeSnapshot(t as Track))
          .slice(0, 60)
      : []
    return { plays, recent }
  } catch {
    return { plays: {}, recent: [] }
  }
}

function loadPlaylists(): Playlist[] {
  try {
    const raw = localStorage.getItem(LS_PLAYLISTS)
    const arr = raw ? JSON.parse(raw) : []
    if (!Array.isArray(arr)) return []
    return arr
      .filter((p: any) => p && typeof p.id === 'string' && typeof p.name === 'string' && Array.isArray(p.tracks))
      .map((p: any) => ({
        id: p.id,
        name: p.name,
        tracks: p.tracks.filter((t: any) => t && typeof t.id === 'string' && typeof t.title === 'string'),
      }))
  } catch {
    return []
  }
}

function loadStyle(): StyleState {
  const empty: StyleState = { accent: '', glowK: 1, clockFont: '', presets: [] }
  try {
    const raw = localStorage.getItem(LS_STYLE)
    const s = raw ? JSON.parse(raw) : {}
    const clampGlow = (v: any) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(2, v)) : 1)
    return {
      accent: typeof s.accent === 'string' ? s.accent : '',
      glowK: clampGlow(s.glowK),
      clockFont: typeof s.clockFont === 'string' ? s.clockFont : '',
      presets: Array.isArray(s.presets)
        ? s.presets
            .filter((p: any) => p && typeof p.id === 'string' && typeof p.name === 'string')
            .map((p: any) => ({
              id: p.id,
              name: p.name,
              accent: typeof p.accent === 'string' ? p.accent : '',
              glowK: clampGlow(p.glowK),
              clockFont: typeof p.clockFont === 'string' ? p.clockFont : '',
            }))
        : [],
    }
  } catch {
    return empty
  }
}

function loadCustomLrc(): Record<string, string> {
  try {
    const raw = localStorage.getItem(LS_CUSTOM_LRC)
    const o = raw ? JSON.parse(raw) : {}
    return o && typeof o === 'object' && !Array.isArray(o) ? (o as Record<string, string>) : {}
  } catch {
    return {}
  }
}

const savedStyle = loadStyle()

// ── Time-of-day color moods (used only when the mood toggle is on and no manual accent is set) ──
const MOODS: Mood[] = [
  { key: 'sky', name: 'Sky Blue', accent: '#4aa8ff', text: '#9bd0ff', fg: '#06121f' },
  { key: 'mint', name: 'Mint', accent: '#38d9a9', text: '#8ef0d2', fg: '#04150f' },
  { key: 'amber', name: 'Amber', accent: '#ffb347', text: '#ffd28a', fg: '#1c1102' },
  { key: 'rose', name: 'Rose', accent: '#ff6b9d', text: '#ffa8c6', fg: '#22060f' },
  { key: 'violet', name: 'Violet', accent: '#a78bfa', text: '#cdbcff', fg: '#0d0720' },
]

function getMoodForHour(hour: number): Mood {
  if (hour >= 5 && hour < 11) return MOODS[0]
  if (hour >= 11 && hour < 17) return MOODS[1]
  if (hour >= 17 && hour < 20) return MOODS[2]
  if (hour >= 20 && hour < 24) return MOODS[3]
  return MOODS[4]
}

function hexToRgb(color: string): [number, number, number] | null {
  const c = String(color || '').trim()
  let m = c.match(/^#([0-9a-f]{3})$/i)
  if (m) return [parseInt(m[1][0] + m[1][0], 16), parseInt(m[1][1] + m[1][1], 16), parseInt(m[1][2] + m[1][2], 16)]
  m = c.match(/^#([0-9a-f]{6})$/i)
  if (m) return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)]
  m = c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i)
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])]
  return null
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')
  )
}

function normalizeHex(color: string, fallback = '#ff7b24'): string {
  const rgb = hexToRgb(color)
  return rgb ? rgbToHex(rgb[0], rgb[1], rgb[2]) : fallback
}

function lightenHex(hex: string, amount: number): string {
  const rgb = hexToRgb(hex)
  if (!rgb) return hex
  return rgbToHex(
    rgb[0] + (255 - rgb[0]) * amount,
    rgb[1] + (255 - rgb[1]) * amount,
    rgb[2] + (255 - rgb[2]) * amount
  )
}

function fgForHex(hex: string): string {
  const rgb = hexToRgb(hex)
  if (!rgb) return '#ffffff'
  const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255
  return lum > 0.58 ? '#0d0907' : '#ffffff'
}

const CLOCK_FONTS: { label: string; value: string }[] = [
  { label: 'Theme default', value: '' },
  { label: 'Anton', value: "'Anton', sans-serif" },
  { label: 'Bebas Neue', value: "'Bebas Neue', sans-serif" },
  { label: 'Oswald', value: "'Oswald', sans-serif" },
  { label: 'Montserrat', value: "'Montserrat', sans-serif" },
  { label: 'Syne', value: "'Syne', sans-serif" },
  { label: 'Playfair Display', value: "'Playfair Display', serif" },
  { label: 'Caveat', value: "'Caveat', cursive" },
  { label: 'JetBrains Mono', value: "'JetBrains Mono', monospace" },
]

const DEFAULT_ACCENT_SWATCHES = [
  '#ff7b24', '#ffb347', '#ff6b9d', '#f43f5e', '#a78bfa',
  '#6366f1', '#4aa8ff', '#38d9a9', '#4ade80', '#facc15',
]

// Local-library files, blob files, 30-second previews, and pre-warmed YouTube streams may crossfade
function isCrossfadeEligible(t: Track | null | undefined): boolean {
  if (!t) return false
  const s = t.src || ''
  return (
    s.startsWith('sonix-media://local/') ||
    s.startsWith('blob:') ||
    s.startsWith('http://127.0.0.1:45678/yt') ||
    /audio-ssl\.itunes\.apple\.com/i.test(s)
  )
}

function isGaplessEligible(t: Track | null | undefined): boolean {
  const src = t?.src || ''
  return src.startsWith('sonix-media://local/') || src.startsWith('blob:')
}

function overlayArtUrl(art: string): string {
  if (!art) return ''
  if (art.startsWith('sonix-media://art/')) {
    return `http://127.0.0.1:45679/art/${art.slice('sonix-media://art/'.length)}`
  }
  if (art.startsWith('blob:')) return ''
  return art
}

// Internal row drags must never be mistaken for dropped files by the stage handler
function isInternalRowDrag(e: React.DragEvent): boolean {
  try {
    return Array.from(e.dataTransfer.types || []).includes('application/x-sonix-row')
  } catch {
    return false
  }
}
function hasDraggedFiles(e: React.DragEvent): boolean {
  try {
    return Array.from(e.dataTransfer.types || []).includes('Files')
  } catch {
    return false
  }
}

function loadResume(): ResumeData | null {
  try {
    const raw = localStorage.getItem(LS_RESUME)
    if (!raw) return null
    const d = JSON.parse(raw)
    if (!d?.track?.id || !Array.isArray(d.results) || d.results.length === 0) return null
    return d as ResumeData
  } catch {
    return null
  }
}
const savedResume = loadResume()

// ── Per-song lyric sync memory ──
const LS_SYNC = 'ibaila-sync-offsets'
function loadSyncOffsets(): Record<string, number> {
  try {
    const raw = localStorage.getItem(LS_SYNC)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

// ── Local music library (Electron only: exposed by electron/preload.cjs) ──
type LibTrack = { id: string; path: string; title: string; artist: string; album: string; dur: number; mtime?: number; size?: number }
type LibState = { roots: string[]; tracks: LibTrack[] }
type CacheInfo = {
  downloadsDir: string
  downloadsBytes: number
  downloadsCount: number
  appCacheBytes: number
  streamCount: number
  searchCount: number
}
function fmtBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const v = bytes / Math.pow(1024, i)
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`
}

type SonixApi = {
  getLibrary: () => Promise<LibState>
  pickLibraryFolder: () => Promise<LibState>
  scanLibrary: () => Promise<LibState>
  removeLibraryFolder: (p: string) => Promise<LibState>
  findMissingLibraryTracks: () => Promise<string[]>
  removeLibraryTracks: (ids: string[]) => Promise<LibState>
  savePlaylistFile: (content: string, name?: string) => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; error?: string }>
  openPlaylistFile: () => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; content?: string; error?: string }>
  onLibraryProgress: (cb: (d: { done: number; total: number }) => void) => () => void
  saveLyricCard: (bytes: Uint8Array, name: string) => Promise<string>
  setExtrasOptions: (o: { closeToTray: boolean; notify: boolean }) => void
  setPlayingState: (playing: boolean) => void
  publishTrayState: (state: TrayPlaybackState) => void
  onTrayCommand: (cb: (command: TrayCommand) => void) => () => void
  trackChanged: (info: { title: string; artist: string; art: string }) => void
  getCacheInfo: () => Promise<CacheInfo>
  clearCache: (mode: 'stream' | 'art' | 'all') => Promise<CacheInfo>
  enforceCacheCap: (capMb: number) => Promise<CacheInfo>
  // Phase 3: Download manager, in-app updater, Listen Together (Party Room)
  startDownload: (job: { id: string; title: string; q: string; videoId?: string; format: 'm4a' | 'mp3' | 'opus' }) => Promise<{ ok: boolean; id: string; file?: string; folder?: string; error?: string }>
  cancelDownload: (id: string) => Promise<boolean>
  onDownloadProgress: (cb: (d: { id: string; progress: number; got: number; total: number }) => void) => () => void
  downloadUpdate: (url: string, name?: string) => Promise<{ ok: boolean; filePath?: string; error?: string }>
  cancelUpdate: () => Promise<boolean>
  installUpdate: (filePath: string) => Promise<{ ok: boolean; error?: string }>
  onUpdateProgress: (cb: (d: { progress: number; got: number; total: number }) => void) => () => void
  hostParty: (code?: string) => Promise<{ ok: boolean } & PartyStatus>
  stopParty: () => Promise<PartyStatus>
  getPartyStatus: () => Promise<PartyStatus>
  broadcastParty: (state: { track: Track | null; playing: boolean; position: number }) => void
  discordConnect: (clientId: string) => void
  discordActivity: (a: DiscordActivity | null) => void
  onMediaCommand: (cb: (cmd: MediaCommand) => void) => () => void
  // Round 3 system features
  getLoginItem: () => Promise<{ supported: boolean; enabled: boolean; error?: string }>
  setLoginItem: (
    enabled: boolean
  ) => Promise<{ ok: boolean; supported: boolean; enabled: boolean; error?: string }>
  setHotkeys: (enabled: boolean) => Promise<{ ok: boolean; enabled: boolean; failed: string[] }>
  exportBackup: (
    content: string,
    name?: string
  ) => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; error?: string }>
  importBackup: () => Promise<{
    ok: boolean
    canceled?: boolean
    filePath?: string
    content?: string
    error?: string
  }>
  // Round 4 OBS overlay
  configureOverlay: (
    enabled: boolean,
    state?: Partial<OverlayState>
  ) => Promise<{ running: boolean; url: string; error?: string }>
  updateOverlay: (state: Partial<OverlayState>) => void
  getLastFmStatus: () => Promise<{ configured: boolean; connected: boolean; username: string }>
  saveLastFmCredentials: (
    apiKey: string,
    apiSecret: string
  ) => Promise<{ configured: boolean; connected: boolean; username: string }>
  beginLastFmAuth: () => Promise<{ opened: boolean }>
  completeLastFmAuth: () => Promise<{ configured: boolean; connected: boolean; username: string }>
  disconnectLastFm: () => Promise<{ configured: boolean; connected: boolean; username: string }>
  scrobbleLastFm: (track: {
    artist: string
    title: string
    album: string
    timestamp: number
    duration: number
  }) => Promise<unknown>
}
type DiscordActivity = {
  title: string
  artist: string
  album: string
  art: string
  playing: boolean
  position: number
  duration: number
}
declare global {
  interface Window {
    sonix?: SonixApi
  }
}

function toB64Url(s: string): string {
  const bytes = new TextEncoder().encode(s)
  let bin = ''
  bytes.forEach((b) => {
    bin += String.fromCharCode(b)
  })
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const libArt = (l: LibTrack) => `sonix-media://art/${toB64Url(l.path)}`
const libSrc = (l: LibTrack) => `sonix-media://local/${toB64Url(l.path)}`
function libToTrack(l: LibTrack): Track {
  return {
    id: l.id,
    title: l.title,
    artist: l.artist,
    album: l.album || 'Music Library',
    art: libArt(l),
    src: libSrc(l),
    vidSrc: '',
    dur: l.dur,
  }
}
function libFmt(sec: number): string {
  if (!sec) return ''
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`
}

const LibraryPanel = memo(function LibraryPanel({
  tracks,
  empty,
  onPlay,
  onMenu,
}: {
  tracks: LibTrack[]
  empty: string
  onPlay: (list: LibTrack[], index: number) => void
  onMenu?: (e: React.MouseEvent, t: LibTrack) => void
}) {
  if (!tracks.length) return <div className="lib-empty">{empty}</div>
  const shown = tracks.slice(0, 150)
  return (
    <div className="lib-list">
      {shown.map((t, i) => (
        <div
          className="lib-row"
          key={t.id}
          onClick={() => onPlay(tracks, i)}
          onContextMenu={(e) => onMenu?.(e, t)}
        >
          <img
            loading="lazy"
            src={libArt(t)}
            alt=""
            onError={(e) => {
              e.currentTarget.style.visibility = 'hidden'
            }}
          />
          <div className="lib-meta">
            <div className="lib-rt">{t.title}</div>
            <div className="lib-ra">
              {t.artist}
              {t.album ? ` · ${t.album}` : ''}
            </div>
          </div>
          <div className="lib-dur">{libFmt(t.dur)}</div>
          {onMenu && (
            <button
              className="lib-row-btn"
              title="Song options (add to queue or playlist)"
              onClick={(e) => {
                e.stopPropagation()
                onMenu(e, t)
              }}
            >
              <Icon name="more" size={15} />
            </button>
          )}
        </div>
      ))}
      {tracks.length > shown.length && (
        <div className="lib-more">
          Showing the first {shown.length} of {tracks.length}. Use the search box to narrow it down.
        </div>
      )}
    </div>
  )
})

// ── Lyric card: draws the current line + cover into a shareable image ──
function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!url) return resolve(null)
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

function toRGB(color: string): [number, number, number] {
  const c = document.createElement('canvas')
  c.width = 1
  c.height = 1
  const g = c.getContext('2d')!
  g.fillStyle = '#ff8c28'
  g.fillStyle = color
  g.fillRect(0, 0, 1, 1)
  const d = g.getImageData(0, 0, 1, 1).data
  return [d[0], d[1], d[2]]
}

function wrapText(g: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const out: string[] = []
  let line = ''
  for (const w of words) {
    const test = line ? `${line} ${w}` : w
    if (g.measureText(test).width > maxW && line) {
      out.push(line)
      line = w
    } else {
      line = test
    }
  }
  if (line) out.push(line)
  return out
}

function fitText(g: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (g.measureText(text).width <= maxW) return text
  let t = text
  while (t.length > 1 && g.measureText(t + '…').width > maxW) t = t.slice(0, -1)
  return t.trimEnd() + '…'
}

async function renderLyricCard(o: {
  text: string
  title: string
  artist: string
  accent: string
  covers: string[]
}): Promise<Blob> {
  try {
    await document.fonts.load('800 48px Inter')
  } catch {}
  let cover: HTMLImageElement | null = null
  for (const u of o.covers) {
    cover = await loadImage(u)
    if (cover) break
  }
  const [ar, ag, ab] = toRGB(o.accent)
  const rgba = (a: number) => `rgba(${ar}, ${ag}, ${ab}, ${a})`
  const W = 1080
  const H = 1350
  const FONT = 'Inter, "Segoe UI", system-ui, sans-serif'

  const draw = (withCover: boolean): HTMLCanvasElement => {
    const c = document.createElement('canvas')
    c.width = W
    c.height = H
    const g = c.getContext('2d')!
    g.fillStyle = '#0b0807'
    g.fillRect(0, 0, W, H)

    if (withCover && cover) {
      const s = Math.max(W / cover.width, H / cover.height) * 1.25
      const w = cover.width * s
      const h = cover.height * s
      g.save()
      g.filter = 'blur(70px) saturate(1.5)'
      g.globalAlpha = 0.7
      g.drawImage(cover, (W - w) / 2, (H - h) / 2, w, h)
      g.restore()
    }
    const glow = g.createRadialGradient(W / 2, 470, 40, W / 2, 470, 820)
    glow.addColorStop(0, rgba(0.38))
    glow.addColorStop(1, rgba(0))
    g.fillStyle = glow
    g.fillRect(0, 0, W, H)
    const shade = g.createLinearGradient(0, 0, 0, H)
    shade.addColorStop(0, 'rgba(0,0,0,0.25)')
    shade.addColorStop(0.55, 'rgba(0,0,0,0.55)')
    shade.addColorStop(1, 'rgba(0,0,0,0.85)')
    g.fillStyle = shade
    g.fillRect(0, 0, W, H)

    g.textAlign = 'center'
    g.textBaseline = 'alphabetic'
    g.fillStyle = 'rgba(255,255,255,0.55)'
    g.font = `700 26px ${FONT}`
    g.fillText('S O N I X', W / 2, 80)

    if (withCover && cover) {
      const cs = 400
      const cx = (W - cs) / 2
      const cy = 112
      g.save()
      g.beginPath()
      g.roundRect(cx, cy, cs, cs, 36)
      g.shadowColor = rgba(0.55)
      g.shadowBlur = 60
      g.fillStyle = '#000'
      g.fill()
      g.shadowBlur = 0
      g.clip()
      const ss = Math.min(cover.width, cover.height)
      g.drawImage(cover, (cover.width - ss) / 2, (cover.height - ss) / 2, ss, ss, cx, cy, cs, cs)
      g.restore()
      g.strokeStyle = rgba(0.7)
      g.lineWidth = 3
      g.beginPath()
      g.roundRect(cx, cy, cs, cs, 36)
      g.stroke()
    }

    g.fillStyle = rgba(0.95)
    g.font = '900 150px Georgia, serif'
    g.fillText('\u201C', W / 2, 660)

    const maxW = 880
    let fs = 96
    let lines: string[] = []
    for (; fs >= 46; fs -= 4) {
      g.font = `800 ${fs}px ${FONT}`
      lines = wrapText(g, o.text, maxW)
      if (lines.length * fs * 1.18 <= 450) break
    }
    const lh = fs * 1.18
    let y = 690 + (450 - lines.length * lh) / 2 + fs * 0.85
    g.fillStyle = '#ffffff'
    g.shadowColor = 'rgba(0,0,0,0.6)'
    g.shadowBlur = 24
    for (const ln of lines) {
      g.fillText(ln, W / 2, y)
      y += lh
    }
    g.shadowBlur = 0

    g.fillStyle = rgba(1)
    g.beginPath()
    g.roundRect(W / 2 - 36, 1190, 72, 6, 3)
    g.fill()

    g.fillStyle = '#ffffff'
    g.font = `700 44px ${FONT}`
    g.fillText(fitText(g, o.title, 900), W / 2, 1262)
    g.fillStyle = 'rgba(255,255,255,0.7)'
    g.font = `500 32px ${FONT}`
    g.fillText(fitText(g, o.artist, 900), W / 2, 1308)
    return c
  }

  const toBlobP = (c: HTMLCanvasElement) =>
    new Promise<Blob>((res, rej) =>
      c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png')
    )
  try {
    return await toBlobP(draw(true))
  } catch {
    return await toBlobP(draw(false))
  }
}

// ── Background that crossfades when the song changes ──
function ArtBackground({ url }: { url: string }) {
  const [layers, setLayers] = useState<{ id: number; url: string }[]>([{ id: 0, url }])
  const idRef = useRef(0)
  useEffect(() => {
    let cancelled = false
    let timer = 0
    const img = new Image()
    img.onload = () => {
      if (cancelled) return
      setLayers((prev) => {
        if (prev[prev.length - 1]?.url === url) return prev
        idRef.current += 1
        return [...prev.slice(-1), { id: idRef.current, url }]
      })
      timer = window.setTimeout(() => setLayers((prev) => prev.slice(-1)), 1100)
    }
    img.src = url
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [url])
  return (
    <>
      {layers.map((l) => (
        <div key={l.id} className="artbg" style={{ backgroundImage: `url("${l.url}")` }} />
      ))}
    </>
  )
}

// ── Focus-style lyrics: the current line is big and bright, the rest fade and blur by distance ──
const FocusLyrics = memo(
  function FocusLyrics({
    lines,
    active,
    seekRef,
  }: {
    lines: Line[]
    active: number
    seekRef: React.MutableRefObject<(t: number) => void>
  }) {
    const wrapRef = useRef<HTMLDivElement>(null)
    const listRef = useRef<HTMLDivElement>(null)
    const itemRefs = useRef<(HTMLDivElement | null)[]>([])

    const center = useCallback(() => {
      const wrap = wrapRef.current
      const list = listRef.current
      const el = itemRefs.current[Math.max(0, active)]
      if (!wrap || !list || !el) return
      const y = el.offsetTop + el.offsetHeight / 2 - wrap.clientHeight / 2
      list.style.transform = `translate3d(0, ${-y}px, 0)`
    }, [active])

    useLayoutEffect(() => {
      center()
    }, [center, lines])

    useEffect(() => {
      window.addEventListener('resize', center)
      return () => window.removeEventListener('resize', center)
    }, [center])

    return (
      <div className="focus-lyrics" ref={wrapRef}>
        <div className="focus-list" ref={listRef}>
          {lines.map((l, i) => {
            const d = i - active
            const ad = Math.abs(d)
            return (
              <div
                key={i}
                ref={(el) => {
                  itemRefs.current[i] = el
                }}
                className={'fl-line' + (d === 0 ? ' on' : '') + (ad > 6 ? ' far' : '')}
                style={{ '--d': Math.min(ad, 6) } as React.CSSProperties}
                onClick={() => seekRef.current(l.t)}
                title="Jump to this line"
              >
                {l.text}
              </div>
            )
          })}
        </div>
      </div>
    )
  },
  (a, b) => a.lines === b.lines && a.active === b.active
)

function VolumeControl({
  volume,
  muted,
  onChange,
  onToggle,
}: {
  volume: number
  muted: boolean
  onChange: (v: number) => void
  onToggle: () => void
}) {
  const v = muted ? 0 : volume
  const pct = Math.round(v * 100)
  const svgProps = {
    width: 16,
    height: 16,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }
  return (
    <div
      className="vol-ctl"
      onWheel={(e) => {
        e.stopPropagation()
        onChange(v + (e.deltaY < 0 ? 0.05 : -0.05))
      }}
    >
      <LiquidMotion anchor="bottom" className="liquid-circle">
        <button className="ib-ico-btn" onClick={onToggle} title={muted || volume === 0 ? 'Unmute' : 'Mute'}>
          <svg {...svgProps}>
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            {v === 0 ? (
              <>
                <line x1="22" y1="9" x2="16" y2="15" />
                <line x1="16" y1="9" x2="22" y2="15" />
              </>
            ) : (
              <>
                <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                {v >= 0.5 && <path d="M19 5a10 10 0 0 1 0 14" />}
              </>
            )}
          </svg>
        </button>
      </LiquidMotion>
      <div className="vol-pop">
        <div className="vol-pop-card">
          <LiquidMotion anchor="bottom" className="liquid-slider" squash={0.05} maxStretch={0.025} magnetDistance={1.5}>
            <input
              className="vol-range"
              type="range"
              min={0}
              max={100}
              step={1}
              value={pct}
              aria-label="Volume"
              style={{ '--fill': `${pct}%` } as React.CSSProperties}
              onChange={(e) => onChange(Number(e.target.value) / 100)}
            />
          </LiquidMotion>
          <span className="vol-pct">{pct}</span>
        </div>
      </div>
    </div>
  )
}

const IDLE_BARS: number[] = Array(28).fill(8)
const SPECTRUM_SLOTS = IDLE_BARS.map((_, i) => i)

type CoverCardProps = {
  t: Track
  i: number
  d: number
  onPick: (t: Track, i: number, isCenter: boolean) => void
}

// One coverflow card. Its movement runs on CSS transitions (GPU-driven), so it stays
// fluid even while the rest of the app updates every frame. Memoized so the
// per-frame updates never re-render the cards.
const CoverCard = memo(function CoverCard({ t, i, d, onPick }: CoverCardProps) {
  const isCenter = d === 0
  const abs = Math.abs(d)
  const scale = isCenter ? 1 : Math.max(0.68, 0.84 - abs * 0.08)
  const rotate = Math.max(-55, Math.min(55, -d * 28))
  const opacity = abs > 3 ? 0 : abs > 2 ? 0.35 : 1 - abs * 0.18
  return (
    <div
      className={'card flow-card' + (isCenter ? ' center-card' : '')}
      onClick={() => onPick(t, i, isCenter)}
      style={{
        transform: `translate3d(${d * 155}px, 0, 0) rotateY(${rotate}deg) scale(${scale})`,
        opacity,
        zIndex: 100 - abs,
        pointerEvents: abs > 3 ? 'none' : 'auto',
      }}
    >
      <img
        key={t.id}
        src={getArtworkUrl(t)}
        alt=""
        onError={(e) => handleImageFallback(e, t)}
      />
      <div className="card-overlay">
        <div className="co-eq">|||</div>
        <div className="co-title">{t.title}</div>
        <div className="co-artist">{t.artist}</div>
      </div>
    </div>
  )
})

export default function App() {
  const audioRef = useRef<HTMLAudioElement>(null)
  const primaryAudioRef = useRef<HTMLAudioElement>(null)
  const secondaryAudioRef = useRef<HTMLAudioElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const lrcInputRef = useRef<HTMLInputElement>(null)

  // Web Audio API refs for Real Beat-Reactive Visualizer + DSP Bass Boost Studio
  const audioCtxRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const bassFilterRef = useRef<BiquadFilterNode | null>(null)
  const trebleFilterRef = useRef<BiquadFilterNode | null>(null)
  const mediaSrcRef = useRef<MediaElementAudioSourceNode | null>(null)
  const compressorRef = useRef<DynamicsCompressorNode | null>(null)
  const makeupGainRef = useRef<GainNode | null>(null)
  const eqFiltersRef = useRef<BiquadFilterNode[]>([])
  const audioSourcesRef = useRef(new WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>())
  const gaplessTrackRef = useRef<{
    track: Track
    index: number
    audio: HTMLAudioElement
  } | null>(null)
  const lastFmListenRef = useRef({
    trackId: '',
    lastPosition: 0,
    listenedSeconds: 0,
    timestamp: 0,
    submitted: false,
  })

  const storedThemeId = Number(savedPrefs.themeId)
  const initialThemeId: ThemeId =
    Number.isInteger(storedThemeId) && storedThemeId >= 1 && storedThemeId <= 9
      ? storedThemeId as ThemeId
      : 3
  const [themeId, setThemeId] = useState<ThemeId>(initialThemeId)

  const [query, setQuery] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const [whatsNewOpen, setWhatsNewOpen] = useState(
    () => localStorage.getItem(LS_WHATS_NEW_SEEN) !== APP_VERSION
  )
  const [searchModalOpen, setSearchModalOpen] = useState(false)
  const [themePickerOpen, setThemePickerOpen] = useState(false)
  const [themeSparkleKey, setThemeSparkleKey] = useState(0)
  const themePickerRef = useRef<HTMLDivElement>(null)
  const dismissWhatsNew = () => {
    localStorage.setItem(LS_WHATS_NEW_SEEN, APP_VERSION)
    setWhatsNewOpen(false)
  }
  const [searching, setSearching] = useState(false)
  const searchSeqRef = useRef(0)
  const [suggestions, setSuggestions] = useState<Track[]>([])
  const [recentSearches, setRecentSearches] = useState<string[]>(loadRecents)

  // Search/Browse list vs Liked Playlist tab
  const [results, setResults] = useState<Track[]>(() => savedResume?.results ?? [])
  const [sidebarTab, setSidebarTab] = useState<'queue' | 'likes'>('queue')
  const [focusIdx, setFocusIdx] = useState(() => savedResume?.focusIdx ?? 0)
  const resumeAtRef = useRef<{ id: string; time: number } | null>(
    savedResume ? { id: savedResume.track.id, time: savedResume.time } : null
  )
  const seekLineRef = useRef<(t: number) => void>(() => {})
  const pickCardRef = useRef<(t: Track, i: number, isCenter: boolean) => void>(() => {})
  pickCardRef.current = (t, i, isCenter) => {
    if (isCenter) playTrack(t, i)
    else setFocusIdx(i)
  }
  const onPickCard = useCallback((t: Track, i: number, isCenter: boolean) => pickCardRef.current(t, i, isCenter), [])
  const [hoverWheelIdx, setHoverWheelIdx] = useState<number | null>(null)

  // Active Playback state
  const [playingTrack, setPlayingTrack] = useState<Track | null>(null)
  const [started, setStarted] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [loadingAudio, setLoadingAudio] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolume] = useState(savedPrefs.volume ?? 0.82)
  const [muted, setMuted] = useState(false)
  const [shuffle, setShuffle] = useState(savedPrefs.shuffle ?? false)
  const [repeatMode, setRepeatMode] = useState<'off' | 'all' | 'one'>(savedPrefs.repeatMode ?? 'off')
  // A-B loop: press once to mark the loop start (A), again at the loop end (B) to engage, once more to clear
  const [abLoop, setAbLoop] = useState<{ a: number | null; b: number | null }>({ a: null, b: null })
  const abLoopRef = useRef(abLoop)
  abLoopRef.current = abLoop
  const [autoRadio, setAutoRadio] = useState(savedPrefs.autoRadio ?? true)

  // Real-Time DSP Audio Studio state (Slowed+Reverb, Phonk Bass Boost, Nightcore)
  const [fxOpen, setFxOpen] = useState(false)
  const [dspPreset, setDspPreset] = useState<DspPreset>('normal')
  const [bassGain, setBassGain] = useState<number>(savedPrefs.bassGain ?? 0)
  const [trebleGain, setTrebleGain] = useState<number>(savedPrefs.trebleGain ?? 0)
  const [equalizerEnabled, setEqualizerEnabled] = useState<boolean>(savedPrefs.equalizerEnabled ?? false)
  const [equalizerGains, setEqualizerGains] = useState<number[]>(() =>
    EQ_BANDS.map((_, i) => {
      const gain = Number(savedPrefs.equalizerGains?.[i])
      return Number.isFinite(gain) ? Math.max(-12, Math.min(12, gain)) : 0
    })
  )
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(savedPrefs.playbackSpeed ?? 1.0)
  const [preservePitch, setPreservePitch] = useState<boolean>(false)

  // Real Beat-Reactive Spectrum Bars (28 bars) & Bass Pulse (0..1).
  // Painted straight to the DOM so the beat never re-renders the app.
  const [beatReactiveGlow, setBeatReactiveGlow] = useState(savedPrefs.beatReactiveGlow ?? false)
  const [beatBg, setBeatBg] = useState<boolean>(savedPrefs.beatBg ?? false)
  const [moodOn, setMoodOn] = useState<boolean>(savedPrefs.moodOn ?? false)
  const [artBounceEnabled, setArtBounceEnabled] = useState<boolean>(savedPrefs.artBounceEnabled ?? false)
  const [liquidAudioReactive, setLiquidAudioReactive] = useState<boolean>(savedPrefs.liquidAudioReactive ?? false)
  const [embersEnabled, setEmbersEnabled] = useState(savedPrefs.embersEnabled ?? true)
  const [lyricFocus, setLyricFocus] = useState<boolean>(savedPrefs.lyricFocus ?? true)
  const [idleHide, setIdleHide] = useState<boolean>(savedPrefs.idleHide ?? true)
  const [idle, setIdle] = useState(false)
  const [libOpen, setLibOpen] = useState(false)
  const [libRoots, setLibRoots] = useState<string[]>([])
  const [libTracks, setLibTracks] = useState<LibTrack[]>([])
  const [libScan, setLibScan] = useState<{ done: number; total: number } | null>(null)
  const [libQuery, setLibQuery] = useState('')
  const [libTab, setLibTab] = useState<'songs' | 'artists' | 'albums' | 'playlists' | 'favorites' | 'history' | 'cleanup'>('songs')
  const [openGroupKey, setOpenGroupKey] = useState<string | null>(null)
  const [missingIds, setMissingIds] = useState<string[]>([])
  const [trims, setTrims] = useState<Record<string, TrackTrim>>(loadTrims)
  const trimsRef = useRef(trims)
  trimsRef.current = trims
  const ytPrewarmedRef = useRef<string>('')
  const [playlists, setPlaylists] = useState<Playlist[]>(loadPlaylists)
  const [playStats, setPlayStats] = useState<PlayStats>(loadPlayStats)
  const lastCountedRef = useRef<{ id: string; at: number } | null>(null)
  const [openPlaylistId, setOpenPlaylistId] = useState<string | null>(null)
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null)
  const [editingPlaylistName, setEditingPlaylistName] = useState('')
  const [newPlaylistName, setNewPlaylistName] = useState('')
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)
  const [rowMenu, setRowMenu] = useState<RowMenuState | null>(null)
  const [rowSubOpen, setRowSubOpen] = useState(false)
  const [rowDrag, setRowDrag] = useState<RowDragState | null>(null)
  const rowDragRef = useRef<{ list: string; from: number } | null>(null)
  const [closeToTray, setCloseToTray] = useState<boolean>(savedPrefs.closeToTray ?? true)
  const [notifyOn, setNotifyOn] = useState<boolean>(savedPrefs.notifyOn ?? true)
  const [discordOn, setDiscordOn] = useState<boolean>(savedPrefs.discordOn ?? false)
  const [discordId, setDiscordId] = useState<string>(savedPrefs.discordId ?? '')

  // Round 2: Style editor (manual accent, glow strength, clock font, named presets)
  const [styleAccent, setStyleAccent] = useState<string>(savedStyle.accent)
  const [glowK, setGlowK] = useState<number>(savedStyle.glowK)
  const [clockFont, setClockFont] = useState<string>(savedStyle.clockFont)
  const [stylePresets, setStylePresets] = useState<StylePreset[]>(savedStyle.presets)
  const [presetName, setPresetName] = useState('')

  // Round 3: System (start with Windows, global hotkeys, backup/restore)
  const [loginSupported, setLoginSupported] = useState(false)
  const [loginEnabled, setLoginEnabled] = useState<boolean>(savedPrefs.startWithWindows ?? false)
  const [hotkeysOn, setHotkeysOn] = useState<boolean>(savedPrefs.hotkeysOn ?? true)
  const [hotkeyReport, setHotkeyReport] = useState<{ ok: boolean; enabled: boolean; failed: string[] } | null>(null)
  const [pendingWipe, setPendingWipe] = useState(false)

  // Round 4: OBS overlay + crossfade
  const [overlayOn, setOverlayOn] = useState<boolean>(savedPrefs.overlayOn ?? false)
  const [overlayStatus, setOverlayStatus] = useState<{ running: boolean; url: string; error?: string } | null>(null)
  const [crossfade, setCrossfade] = useState<number>(typeof savedPrefs.crossfade === 'number' ? savedPrefs.crossfade : 0)
  // Phase 1: Audio output device, Smart Volume Normalization, Smart Cache Manager
  const [normalizeOn, setNormalizeOn] = useState<boolean>(savedPrefs.normalizeOn ?? false)
  const [outputDeviceId, setOutputDeviceId] = useState<string>(typeof savedPrefs.outputDeviceId === 'string' ? savedPrefs.outputDeviceId : '')
  const [outputDevices, setOutputDevices] = useState<{ deviceId: string; label: string }[]>([])
  const [cacheCapMb, setCacheCapMb] = useState<number>(typeof savedPrefs.cacheCapMb === 'number' ? savedPrefs.cacheCapMb : 500)
  const [cacheInfo, setCacheInfo] = useState<CacheInfo | null>(null)
  const [glassTunerOpen, setGlassTunerOpen] = useState(false)
  const [glassBlur, setGlassBlur] = useState<number>(typeof savedPrefs.glassBlur === 'number' ? savedPrefs.glassBlur : 0.35)
  const [glassBend, setGlassBend] = useState<number>(typeof savedPrefs.glassBend === 'number' ? savedPrefs.glassBend : 55)
  const [glassBounce, setGlassBounce] = useState<number>(typeof savedPrefs.glassBounce === 'number' ? savedPrefs.glassBounce : 1.15)
  const [ytPlUrl, setYtPlUrl] = useState('')
  const [ytPlLoading, setYtPlLoading] = useState(false)
  const [gaplessPlayback, setGaplessPlayback] = useState<boolean>(savedPrefs.gaplessPlayback ?? true)
  const [lastFmEnabled, setLastFmEnabled] = useState<boolean>(savedPrefs.lastFmEnabled ?? false)
  const [lastFmStatus, setLastFmStatus] = useState<LastFmStatus>({
    configured: false,
    connected: false,
    username: '',
  })
  const [lastFmApiKey, setLastFmApiKey] = useState('')
  const [lastFmApiSecret, setLastFmApiSecret] = useState('')
  const [lastFmBusy, setLastFmBusy] = useState(false)
  const [lastFmError, setLastFmError] = useState('')
  const [lastFmAuthorizationPending, setLastFmAuthorizationPending] = useState(false)
  const [lastFmEditCredentials, setLastFmEditCredentials] = useState(false)

  const [helpOpen, setHelpOpen] = useState(false)
  const mediaCmdRef = useRef<(c: MediaCommand) => void>(() => {})
  const trayCmdRef = useRef<(command: TrayCommand) => void>(() => {})
  const exportCardRef = useRef<() => void>(() => {})
  const libPlayRef = useRef<(list: LibTrack[], index: number, shuffled?: boolean) => void>(() => {})
  const onLibPlay = useCallback((list: LibTrack[], index: number) => libPlayRef.current(list, index), [])
  const libFiltered = useMemo(() => {
    const q = libQuery.trim().toLowerCase()
    if (!q) return libTracks
    return libTracks.filter((t) => `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(q))
  }, [libTracks, libQuery])
  const artistGroups = useMemo(() => groupByArtist(libTracks, libArt), [libTracks])
  const albumGroups = useMemo(() => groupByAlbum(libTracks, libArt), [libTracks])
  const smartPlaylists = useMemo(
    () => buildSmartPlaylists(libTracks, playStats, libToTrack),
    [libTracks, playStats]
  )
  const duplicateGroups = useMemo(() => findDuplicateGroups(libTracks), [libTracks])
  // Top tracks: play counts merged with live library tracks (fresh art/src) and history snapshots
  const topTracks = useMemo(() => {
    const byId = new Map<string, Track>()
    libTracks.forEach((l) => {
      if (!byId.has(l.id)) byId.set(l.id, libToTrack(l))
    })
    playStats.recent.forEach((t) => {
      if (!byId.has(t.id)) byId.set(t.id, t)
    })
    return Object.entries(playStats.plays)
      .sort((a, b) => b[1].n - a[1].n || b[1].last - a[1].last)
      .map(([id, e]) => (byId.has(id) ? { t: byId.get(id) as Track, n: e.n } : null))
      .filter((x): x is { t: Track; n: number } => !!x)
      .slice(0, 50)
  }, [playStats, libTracks])
  const beatMapRef = useRef<{ onsets: Float32Array; stepSec: number } | null>(null)
  const pulseRef = useRef(0)
  const stageRef = useRef<HTMLDivElement>(null)
  const spectrumRef = useRef<HTMLDivElement>(null)
  const progressRef = useRef(0)
  const spectrumBarsRef = useRef<number[]>(IDLE_BARS)
  const beatPrefsRef = useRef({ glow: beatReactiveGlow, bg: beatBg, artBounce: artBounceEnabled, liquidAudio: liquidAudioReactive })
  beatPrefsRef.current = { glow: beatReactiveGlow, bg: beatBg, artBounce: artBounceEnabled, liquidAudio: liquidAudioReactive }

  const syncBeatVars = (pulse: number) => {
    const el = stageRef.current
    if (!el) return
    const prefs = beatPrefsRef.current
    const safePulse = Math.max(0, Math.min(1, pulse))
    el.style.setProperty('--beat', prefs.glow ? safePulse.toFixed(3) : '0')
    el.style.setProperty('--beat-bg', prefs.bg ? safePulse.toFixed(3) : '0')
    el.style.setProperty('--bounce', prefs.artBounce ? safePulse.toFixed(3) : '0')
    el.style.setProperty('--liquid-beat-scale', (1 + (prefs.liquidAudio ? safePulse * 0.003 : 0)).toFixed(4))
  }

  const paintSpectrum = (bars: number[]) => {
    const el = spectrumRef.current
    if (!el) return
    const prog = progressRef.current
    for (let i = 0; i < el.children.length; i++) {
      const bar = el.children[i] as HTMLElement
      bar.style.height = `${bars[i] ?? 8}px`
      bar.classList.toggle('on', i / 28 <= prog)
    }
  }

  // Crossfade: outgoing tail audio element + latest settings for the 60fps loop
  const fadeAudioRef = useRef<HTMLAudioElement | null>(null)
  const fadeTimerRef = useRef<number | null>(null)
  const crossfadingRef = useRef(false)
  const effectiveVolRef = useRef(0)
  const xfadeRef = useRef<{ sec: number; start: () => void }>({ sec: 0, start: () => {} })

  // Offline Download & Drag-Drop state
  const [downloadingTrack, setDownloadingTrack] = useState(false)
  const [downloadProgress, setDownloadProgress] = useState<{
    phase: 'resolving' | 'downloading'
    percent: number | null
    received: number
    total: number | null
  } | null>(null)
  const [toastMsg, setToastMsg] = useState('')
  const [customVideoUrl, setCustomVideoUrl] = useState<string | null>(null)
  const [isDraggingOver, setIsDraggingOver] = useState(false)

  // Settings & GitHub Updater Modal state
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<'general' | 'style' | 'system' | 'storage' | 'updates'>('general')
  const [ghRepo, setGhRepo] = useState(
    !savedPrefs.ghRepo || savedPrefs.ghRepo === 'JohnssNoww001/ibaila'
      ? DEFAULT_GH_REPO
      : savedPrefs.ghRepo
  )
  const [updateStatus, setUpdateStatus] = useState<'idle' | 'checking' | 'latest' | 'available' | 'error'>('idle')
  const [latestRelease, setLatestRelease] = useState<{ tag: string; notes: string; url: string; exeUrl?: string } | null>(null)
  const [updatePromptOpen, setUpdatePromptOpen] = useState(false)
  const [updateDlPct, setUpdateDlPct] = useState<number | null>(null)
  const [updateDlPath, setUpdateDlPath] = useState<string>('')
  const [downloadsFolder, setDownloadsFolder] = useState('Local Offline Library')

  // Phase 3: SoniX Wrapped, Offline Download Manager, Listen Together (Party Room)
  const [wrappedLog, setWrappedLog] = useState<WrappedLog>(loadWrappedLog)
  const [wrappedAutoShow, setWrappedAutoShow] = useState<boolean>(savedPrefs.wrappedAutoShow ?? false)
  const [wrappedOpen, setWrappedOpen] = useState<boolean>(Boolean(savedPrefs.wrappedAutoShow))
  const [showSplash, setShowSplash] = useState<boolean>(true)
  const [dlFormat, setDlFormat] = useState<'m4a' | 'mp3' | 'opus'>('m4a')
  const [dlJobs, setDlJobs] = useState<DownloadJob[]>([])
  const [partyStatus, setPartyStatus] = useState<PartyStatus>({ hosting: false })
  const [partyJoinUrl, setPartyJoinUrl] = useState('')
  const [partyJoinCode, setPartyJoinCode] = useState('')
  const [partyJoined, setPartyJoined] = useState(false)
  const partyEsRef = useRef<EventSource | null>(null)

  useEffect(() => {
    fetch('http://127.0.0.1:45678/window?action=status')
      .then((r) => r.json())
      .then((d) => {
        if (d?.downloadsDir) setDownloadsFolder(d.downloadsDir)
      })
      .catch(() => {})
  }, [])

  // Sleep Timer state
  const [sleepRemaining, setSleepRemaining] = useState<number | null>(null)

  // Favorites & Dynamic Colors
  const [likedIds, setLikedIds] = useState<Record<string, boolean>>(loadLikes)
  const [likedTracks, setLikedTracks] = useState<Track[]>(loadLikedTracks)
  const [dynColors, setDynColors] = useState<{ accent: string; text: string; fg: string } | null>(null)
  const [autoColor, setAutoColor] = useState(savedPrefs.autoColor ?? true)

  // Lyrics & View toggles
  const [lyricsMode, setLyricsMode] = useState(false)
  const [hideStageCard, setHideStageCard] = useState(false)
  const [syncPopupOpen, setSyncPopupOpen] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(true)
  const [sidebarVisible, setSidebarVisible] = useState(true)
  const [showWallClock, setShowWallClock] = useState(true)
  const [lyricVersions, setLyricVersions] = useState<Line[][]>([])
  const [lyricVerIdx, setLyricVerIdx] = useState(0)
  const [loadingLyrics, setLoadingLyrics] = useState(false)
  const [offset, setOffset] = useState(0)

  const [videoMode, setVideoMode] = useState(savedPrefs.videoMode ?? true)
  const [vidFailed, setVidFailed] = useState(false)
  const [msg, setMsg] = useState('')
  const [nowDate, setNowDate] = useState(new Date())

  const activeSidebarList = sidebarTab === 'likes' ? likedTracks : results

  function showToast(text: string) {
    setToastMsg(text)
    setTimeout(() => setToastMsg((cur) => (cur === text ? '' : cur)), 3800)
  }

  // Apply Smart Volume Normalization settings in real time
  useEffect(() => {
    const comp = compressorRef.current
    const gain = makeupGainRef.current
    const ctx = audioCtxRef.current
    if (!comp || !gain || !ctx) return
    const now = ctx.currentTime
    if (normalizeOn) {
      comp.threshold.setTargetAtTime(-24, now, 0.05)
      comp.knee.setTargetAtTime(18, now, 0.05)
      comp.ratio.setTargetAtTime(6, now, 0.05)
      comp.attack.setTargetAtTime(0.005, now, 0.05)
      comp.release.setTargetAtTime(0.25, now, 0.05)
      gain.gain.setTargetAtTime(1.22, now, 0.05)
    } else {
      comp.threshold.setTargetAtTime(0, now, 0.05)
      comp.knee.setTargetAtTime(0, now, 0.05)
      comp.ratio.setTargetAtTime(1, now, 0.05)
      gain.gain.setTargetAtTime(1, now, 0.05)
    }
  }, [normalizeOn, playingTrack?.id])

  // Enumerate available audio output devices (speakers, headsets, DACs)
  useEffect(() => {
    const md = navigator.mediaDevices
    if (!md?.enumerateDevices) return
    let cancelled = false
    const refresh = () => {
      md.enumerateDevices()
        .then((list) => {
          if (cancelled) return
          const outs = list
            .filter((d) => d.kind === 'audiooutput')
            .map((d, i) => ({
              deviceId: d.deviceId,
              label: d.label || (d.deviceId === 'default' ? 'System Default' : `Output Device ${i + 1}`),
            }))
          setOutputDevices(outs)
        })
        .catch(() => {})
    }
    refresh()
    md.addEventListener?.('devicechange', refresh)
    return () => {
      cancelled = true
      md.removeEventListener?.('devicechange', refresh)
    }
  }, [settingsOpen])

  // Route playback to the selected audio output device
  useEffect(() => {
    const a = audioRef.current as any
    if (!a?.setSinkId) return
    a.setSinkId(outputDeviceId || '').catch(() => {
      if (outputDeviceId) {
        setOutputDeviceId('')
        a.setSinkId('').catch(() => {})
      }
    })
  }, [outputDeviceId, playingTrack?.id])

  useEffect(() => {
    let active = true
    window.sonix?.getLastFmStatus()
      .then((status) => {
        if (active) setLastFmStatus(status)
      })
      .catch((error: unknown) => {
        if (active) setLastFmError(error instanceof Error ? error.message : 'Could not load Last.fm status.')
      })
    return () => {
      active = false
    }
  }, [])

  async function saveLastFmSetup() {
    const api = window.sonix
    if (!api) return
    setLastFmBusy(true)
    setLastFmError('')
    try {
      const status = await api.saveLastFmCredentials(lastFmApiKey, lastFmApiSecret)
      setLastFmStatus(status)
      setLastFmApiSecret('')
      setLastFmEditCredentials(false)
      setLastFmAuthorizationPending(false)
      if (!status.connected) setLastFmEnabled(false)
      showToast('Last.fm API credentials saved securely.')
    } catch (error) {
      setLastFmError(error instanceof Error ? error.message : 'Could not save Last.fm credentials.')
    } finally {
      setLastFmBusy(false)
    }
  }

  async function beginLastFmAuthorization() {
    const api = window.sonix
    if (!api) return
    setLastFmBusy(true)
    setLastFmError('')
    try {
      await api.beginLastFmAuth()
      setLastFmAuthorizationPending(true)
    } catch (error) {
      setLastFmError(error instanceof Error ? error.message : 'Could not start Last.fm authorization.')
    } finally {
      setLastFmBusy(false)
    }
  }

  async function completeLastFmAuthorization() {
    const api = window.sonix
    if (!api) return
    setLastFmBusy(true)
    setLastFmError('')
    try {
      const status = await api.completeLastFmAuth()
      setLastFmStatus(status)
      setLastFmAuthorizationPending(false)
      showToast(`Connected to Last.fm as ${status.username}.`)
    } catch (error) {
      setLastFmError(error instanceof Error ? error.message : 'Could not finish Last.fm authorization.')
    } finally {
      setLastFmBusy(false)
    }
  }

  async function disconnectLastFmAccount() {
    const api = window.sonix
    if (!api) return
    setLastFmBusy(true)
    setLastFmError('')
    try {
      const status = await api.disconnectLastFm()
      setLastFmStatus(status)
      setLastFmEnabled(false)
      setLastFmAuthorizationPending(false)
      showToast('Last.fm account disconnected.')
    } catch (error) {
      setLastFmError(error instanceof Error ? error.message : 'Could not disconnect Last.fm.')
    } finally {
      setLastFmBusy(false)
    }
  }

  useEffect(() => {
    if (!lastFmEnabled || !lastFmStatus.connected) return
    const timer = window.setInterval(() => {
      const track = playingTrack
      const audio = audioRef.current
      if (!track || !audio) return

      const listen = lastFmListenRef.current
      if (listen.trackId !== track.id) {
        listen.trackId = track.id
        listen.lastPosition = audio.currentTime
        listen.listenedSeconds = 0
        listen.timestamp = Math.floor(Date.now() / 1000)
        listen.submitted = false
      }

      const position = audio.currentTime
      if (!playing || audio.paused) {
        listen.lastPosition = position
        return
      }
      const elapsed = position - listen.lastPosition
      if (elapsed > 0 && elapsed <= 2.5) listen.listenedSeconds += elapsed
      listen.lastPosition = position

      const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : track.dur
      if (duration < 30 || listen.submitted || listen.listenedSeconds < Math.min(240, duration / 2)) return

      listen.submitted = true
      const api = window.sonix
      if (!api) return
      void api.scrobbleLastFm({
        artist: track.artist,
        title: track.title,
        album: track.album,
        timestamp: listen.timestamp,
        duration: Math.floor(duration),
      }).catch((error: unknown) => {
        setLastFmError(error instanceof Error ? error.message : 'Last.fm could not submit this scrobble.')
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [lastFmEnabled, lastFmStatus.connected, playingTrack?.id, playing])

  // Build the audio-effects graph from the playback element on the first user gesture.
  function ensureWebAudioGraph(target = audioRef.current) {
    const audio = target
    if (!audio) return

    const connectSource = (element: HTMLAudioElement) => {
      if (!audioCtxRef.current || !bassFilterRef.current) return
      if (audioSourcesRef.current.has(element)) return
      element.crossOrigin = 'anonymous'
      const source = audioCtxRef.current.createMediaElementSource(element)
      source.connect(bassFilterRef.current)
      audioSourcesRef.current.set(element, source)
    }

    try {
      if (!audioCtxRef.current) {
        const AudioContextConstructor = window.AudioContext || (window as any).webkitAudioContext
        if (!AudioContextConstructor) throw new Error('Web Audio is not supported by this browser.')
        const context: AudioContext = new AudioContextConstructor()
        const bass = context.createBiquadFilter()
        bass.type = 'lowshelf'
        bass.frequency.value = 110
        bass.gain.value = bassGain
        const equalizer = EQ_BANDS.map(({ frequency }, index) => {
          const filter = context.createBiquadFilter()
          filter.type = 'peaking'
          filter.frequency.value = frequency
          filter.Q.value = 0.9
          filter.gain.value = equalizerEnabled ? equalizerGains[index] ?? 0 : 0
          return filter
        })
        const treble = context.createBiquadFilter()
        treble.type = 'highshelf'
        treble.frequency.value = 8000
        treble.gain.value = trebleGain

        const filters = [bass, ...equalizer, treble]
        filters.forEach((filter, index) => {
          const next = filters[index + 1]
          filter.connect(next || context.destination)
        })
        audioCtxRef.current = context
        bassFilterRef.current = bass
        eqFiltersRef.current = equalizer
        trebleFilterRef.current = treble
      }

      connectSource(audio)
      const primary = primaryAudioRef.current
      if (primary && primary.src) connectSource(primary)
      const secondary = secondaryAudioRef.current
      if (secondary && secondary.src) connectSource(secondary)
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume()
      }
    } catch (error) {
      console.error('Could not initialize the audio effects graph:', error)
      showToast('Audio effects could not start; check the current audio source.')
    }
  }

  // Update the DSP and multiband equalizer filters in real time.
  useEffect(() => {
    if (bassFilterRef.current) bassFilterRef.current.gain.value = bassGain
    if (trebleFilterRef.current) trebleFilterRef.current.gain.value = trebleGain
    eqFiltersRef.current.forEach((filter, index) => {
      filter.gain.value = equalizerEnabled ? equalizerGains[index] ?? 0 : 0
    })
  }, [bassGain, trebleGain, equalizerEnabled, equalizerGains])

  // Update Playback Speed & Pitch (Slowed+Reverb / Nightcore)
  useEffect(() => {
    const a = audioRef.current
    if (!a) return
    a.playbackRate = playbackSpeed
    ;(a as any).preservesPitch = preservePitch
    ;(a as any).mozPreservesPitch = preservePitch
    ;(a as any).webkitPreservesPitch = preservePitch
  }, [playbackSpeed, preservePitch, playingTrack?.id])

  function applyDspPreset(p: DspPreset) {
    setDspPreset(p)
    if (p === 'normal') {
      setBassGain(0)
      setTrebleGain(0)
      setPlaybackSpeed(1.0)
      setPreservePitch(false)
    } else if (p === 'phonk') {
      setBassGain(11)
      setTrebleGain(3)
      setPlaybackSpeed(1.0)
      setPreservePitch(false)
    } else if (p === 'slowed') {
      setBassGain(7)
      setTrebleGain(-2)
      setPlaybackSpeed(0.86)
      setPreservePitch(false) // false gives authentic analog vinyl tape pitch drop!
    } else if (p === 'nightcore') {
      setBassGain(3)
      setTrebleGain(4)
      setPlaybackSpeed(1.18)
      setPreservePitch(false)
    } else if (p === 'vocal') {
      setBassGain(-3)
      setTrebleGain(6)
      setPlaybackSpeed(1.0)
      setPreservePitch(true)
    }
  }

  useEffect(() => {
    localStorage.setItem(LS_LIKES, JSON.stringify(likedIds))
  }, [likedIds])

  useEffect(() => {
    localStorage.setItem(LS_LIKED_TRACKS, JSON.stringify(likedTracks))
  }, [likedTracks])

  useEffect(() => {
    try {
      localStorage.setItem(LS_PLAYLISTS, JSON.stringify(playlists))
    } catch {}
  }, [playlists])

  useEffect(() => {
    try {
      localStorage.setItem(
        LS_STYLE,
        JSON.stringify({ accent: styleAccent, glowK, clockFont, presets: stylePresets })
      )
    } catch {}
  }, [styleAccent, glowK, clockFont, stylePresets])

  useEffect(() => {
    localStorage.setItem(
      LS_PREFS,
      JSON.stringify({
        themeId,
        volume,
        autoColor,
        videoMode,
        shuffle,
        repeatMode,
        autoRadio,
        bassGain,
        trebleGain,
        equalizerEnabled,
        equalizerGains,
        playbackSpeed,
        beatReactiveGlow,
        beatBg,
        moodOn,
        artBounceEnabled,
        liquidAudioReactive,
        embersEnabled,
        lyricFocus,
        idleHide,
        closeToTray,
        notifyOn,
        discordOn,
        discordId,
        ghRepo,
        hotkeysOn,
        startWithWindows: loginEnabled,
        overlayOn,
        crossfade,
        normalizeOn,
        outputDeviceId,
        cacheCapMb,
        wrappedAutoShow,
        glassBlur,
        glassBend,
        glassBounce,
        gaplessPlayback,
        lastFmEnabled,
      })
    )
  }, [
    themeId,
    volume,
    autoColor,
    videoMode,
    shuffle,
    repeatMode,
    autoRadio,
    bassGain,
    trebleGain,
    equalizerEnabled,
    equalizerGains,
    playbackSpeed,
    beatReactiveGlow,
    beatBg,
    moodOn,
    artBounceEnabled,
    liquidAudioReactive,
    embersEnabled,
    lyricFocus,
    idleHide,
    closeToTray,
    notifyOn,
    glassBlur,
    glassBend,
    glassBounce,
    discordOn,
    discordId,
    ghRepo,
    hotkeysOn,
    loginEnabled,
    overlayOn,
    crossfade,
    normalizeOn,
    outputDeviceId,
    cacheCapMb,
    wrappedAutoShow,
    gaplessPlayback,
    lastFmEnabled,
  ])

  useEffect(() => {
    localStorage.setItem(LS_RECENTS, JSON.stringify(recentSearches))
  }, [recentSearches])

  // Remember what was playing so the next launch can pick up where you left off
  const resumeStateRef = useRef({ playingTrack, started, results })
  resumeStateRef.current = { playingTrack, started, results }
  const saveResume = useCallback(() => {
    const { playingTrack: pt, started: st, results: rs } = resumeStateRef.current
    const a = audioRef.current
    if (!st || !pt || !a || (pt.src || '').startsWith('blob:')) return
    const idx = rs.findIndex((r) => r.id === pt.id)
    const start = Math.max(0, (idx === -1 ? 0 : idx) - 10)
    const safe = rs.slice(start, start + 80).filter((r) => !(r.src || '').startsWith('blob:'))
    const list = safe.some((r) => r.id === pt.id) ? safe : [pt, ...safe]
    const focus = Math.max(0, list.findIndex((r) => r.id === pt.id))
    try {
      localStorage.setItem(
        LS_RESUME,
        JSON.stringify({ track: pt, results: list, focusIdx: focus, time: a.currentTime })
      )
    } catch {}
  }, [])

  useEffect(() => {
    const id = window.setInterval(saveResume, 4000)
    window.addEventListener('beforeunload', saveResume)
    return () => {
      window.clearInterval(id)
      window.removeEventListener('beforeunload', saveResume)
    }
  }, [saveResume])

  // Local music library: load what was scanned before and follow scan progress
  useEffect(() => {
    const api = window.sonix
    if (!api) return
    api
      .getLibrary()
      .then((l) => {
        setLibRoots(l.roots)
        setLibTracks(l.tracks)
      })
      .catch(() => {})
    return api.onLibraryProgress((d) => setLibScan(d))
  }, [])

  // Ctrl+L opens the library, Esc closes it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l' && window.sonix) {
        e.preventDefault()
        setLibOpen((o) => !o)
      } else if (e.key === 'Escape') {
        setLibOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Idle cinema mode: hide the controls after a while without mouse or keyboard activity
  useEffect(() => {
    const modalOpen = fxOpen || settingsOpen || searchModalOpen || libOpen
    if (!idleHide || !playing || modalOpen) {
      setIdle(false)
      return
    }
    const IDLE_MS = 15000
    let timer = window.setTimeout(() => setIdle(true), IDLE_MS)
    const wake = () => {
      setIdle(false)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setIdle(true), IDLE_MS)
    }
    const evs = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart']
    evs.forEach((ev) => window.addEventListener(ev, wake, { passive: true }))
    return () => {
      window.clearTimeout(timer)
      evs.forEach((ev) => window.removeEventListener(ev, wake))
    }
  }, [idleHide, playing, fxOpen, settingsOpen, searchModalOpen, libOpen])

  // Tray + notification preferences, and tray menu commands (play / next / previous)
  useEffect(() => {
    window.sonix?.setExtrasOptions({ closeToTray, notify: notifyOn })
  }, [closeToTray, notifyOn])

  // Keep Windows taskbar thumbnail play/pause button in sync
  useEffect(() => {
    window.sonix?.setPlayingState?.(playing)
  }, [playing])

  // Refresh cache stats when opening Storage settings & enforce cache size cap
  useEffect(() => {
    const api = window.sonix
    if (!api?.enforceCacheCap) return
    api.enforceCacheCap(cacheCapMb).then(setCacheInfo).catch(() => {})
  }, [cacheCapMb])

  useEffect(() => {
    if (!settingsOpen || settingsTab !== 'storage') return
    window.sonix?.getCacheInfo?.().then(setCacheInfo).catch(() => {})
  }, [settingsOpen, settingsTab])

  // Subscribe to Download Manager & In-App Updater progress events
  useEffect(() => {
    const api = window.sonix
    if (!api) return
    const offDl = api.onDownloadProgress?.((d) => {
      setDlJobs((cur) => cur.map((j) => (j.id === d.id ? { ...j, progress: d.progress } : j)))
    })
    const offUp = api.onUpdateProgress?.((d) => {
      setUpdateDlPct(d.progress)
    })
    api.getPartyStatus?.().then(setPartyStatus).catch(() => {})
    return () => {
      offDl?.()
      offUp?.()
      partyEsRef.current?.close()
    }
  }, [])

  // Broadcast playback state when hosting a Listen Together (Party Room)
  useEffect(() => {
    if (!partyStatus.hosting || !window.sonix?.broadcastParty) return
    window.sonix.broadcastParty({
      track: playingTrack ? sanitizeSnapshot(playingTrack) : null,
      playing,
      position: Math.round(time),
    })
  }, [partyStatus.hosting, playingTrack?.id, playing, Math.floor(time / 5)])

  async function queueDownload(t: Track, fmtOverride?: 'm4a' | 'mp3' | 'opus') {
    const format = fmtOverride || dlFormat
    const id = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const job: DownloadJob = {
      id,
      title: t.title,
      artist: t.artist,
      q: `${t.artist} - ${t.title}`,
      videoId: t.videoId,
      format,
      status: 'downloading',
      progress: 0,
    }
    setDlJobs((cur) => [job, ...cur])
    if (!window.sonix?.startDownload) {
      downloadCurrentTrack()
      return
    }
    showToast(`Downloading "${t.title}" (.${format})…`)
    const res = await window.sonix.startDownload({
      id,
      title: `${t.artist} - ${t.title}`,
      q: job.q,
      videoId: job.videoId,
      format,
    })
    setDlJobs((cur) =>
      cur.map((j) =>
        j.id === id
          ? {
              ...j,
              status: res.ok ? 'done' : res.error === 'Canceled' ? 'canceled' : 'error',
              progress: res.ok ? 100 : j.progress,
              file: res.file,
              error: res.error,
            }
          : j
      )
    )
    if (res.ok) showToast(`Saved ${res.file}`)
    else if (res.error !== 'Canceled') showToast(`Download failed: ${res.error || 'Unknown error'}`)
  }

  function joinPartyRoom() {
    const base = partyJoinUrl.trim().replace(/\/+$/, '')
    const code = partyJoinCode.trim().toUpperCase()
    if (!base || !code) return showToast('Enter host URL and room code')
    partyEsRef.current?.close()
    try {
      const es = new EventSource(`${base}/events?code=${encodeURIComponent(code)}`)
      es.addEventListener('state', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data)
          setPartyJoined(true)
          if (data.track && data.track.id && data.track.id !== playingTrack?.id) {
            const tr: Track = {
              ...data.track,
              src: data.track.src || (data.track.videoId
                ? `http://127.0.0.1:45678/yt?id=${data.track.videoId}&dur=${data.track.dur || 0}`
                : `http://127.0.0.1:45678/yt?q=${enc(data.track.searchQ || `${data.track.artist} - ${data.track.title}`)}&dur=${data.track.dur || 0}`),
              vidSrc: data.track.vidSrc || '',
            }
            playTrack(tr)
          }
          const a = audioRef.current
          if (a) {
            if (typeof data.position === 'number' && Math.abs(a.currentTime - data.position) > 6) {
              try { a.currentTime = data.position } catch {}
            }
            if (data.playing && a.paused) a.play().catch(() => {})
            else if (!data.playing && !a.paused) a.pause()
          }
        } catch {}
      })
      es.onerror = () => {
        setPartyJoined(false)
        showToast('Party Room connection lost or invalid code')
      }
      partyEsRef.current = es
      showToast('Joined Listen Together room!')
    } catch {
      showToast('Could not connect to Party Room')
    }
  }

  function leavePartyRoom() {
    partyEsRef.current?.close()
    partyEsRef.current = null
    setPartyJoined(false)
    showToast('Left Party Room')
  }

  useEffect(() => {
    const api = window.sonix
    if (!api) return
    return api.onMediaCommand((c) => mediaCmdRef.current(c))
  }, [])

  useEffect(() => {
    const api = window.sonix
    if (!api) return
    return api.onTrayCommand((command) => trayCmdRef.current(command))
  }, [])

  // Row options menu: close on outside click, scroll, resize or Escape
  useEffect(() => {
    if (!rowMenu) return
    const close = () => {
      setRowMenu(null)
      setRowSubOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [rowMenu])

  // Leaving the library resets its playlists sub-view
  useEffect(() => {
    if (!libOpen) {
      setOpenPlaylistId(null)
      setEditingPlaylistId(null)
      setPendingDeleteId(null)
    }
  }, [libOpen])

  // Start with Windows: read the real Windows setting once at launch
  useEffect(() => {
    const api = window.sonix
    if (!api?.getLoginItem) return
    api
      .getLoginItem()
      .then((r) => {
        setLoginSupported(!!r.supported)
        setLoginEnabled(!!r.enabled)
      })
      .catch(() => {})
  }, [])

  // Global hotkeys: (re)register whenever the toggle changes
  useEffect(() => {
    const api = window.sonix
    if (!api?.setHotkeys) return
    let cancelled = false
    api
      .setHotkeys(hotkeysOn)
      .then((r) => {
        if (cancelled) return
        setHotkeyReport(r)
        if (hotkeysOn && r.failed && r.failed.length > 0) {
          showToast(`Some global hotkeys were already taken: ${r.failed.join(', ')}`)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [hotkeysOn])

  // Song changed: update the tray tooltip and (when the window is hidden or unfocused) show a pop-up
  useEffect(() => {
    const t = playingTrack
    if (!t) return
    window.sonix?.trackChanged({
      title: t.title,
      artist: t.artist,
      art: /^https?:/i.test(t.art) ? t.art : '',
    })
  }, [playingTrack?.id])

  // Discord "Listening to" status
  useEffect(() => {
    window.sonix?.discordConnect(discordOn ? discordId.trim() : '')
  }, [discordOn, discordId])

  useEffect(() => {
    const api = window.sonix
    if (!api || !discordOn || !discordId.trim()) return
    const t = playingTrack
    if (!t) {
      api.discordActivity(null)
      return
    }
    const timer = window.setTimeout(() => {
      const a = audioRef.current
      api.discordActivity({
        title: t.title,
        artist: t.artist,
        album: t.album,
        art: /^https?:/i.test(t.art) ? t.art : '',
        playing,
        position: a ? a.currentTime : 0,
        duration: a && isFinite(a.duration) && a.duration > 0 ? a.duration : t.dur || 0,
      })
    }, 1200)
    return () => window.clearTimeout(timer)
  }, [playingTrack?.id, playing, discordOn, discordId])

  // Ctrl+Shift+S saves the current lyric as an image
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault()
        exportCardRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!savedResume) return
    const m = Math.floor(savedResume.time / 60)
    const sec = Math.floor(savedResume.time % 60)
    showToast(
      `Ready to resume "${savedResume.track.title}"` +
        (savedResume.time > 3 ? ` at ${m}:${String(sec).padStart(2, '0')}` : '') +
        ', press play'
    )
  }, [])

  useEffect(() => {
    if (sleepRemaining === null) return
    if (sleepRemaining <= 0) {
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current.volume = muted ? 0 : volume
      }
      setSleepRemaining(null)
      return
    }
    if (sleepRemaining <= 10 && audioRef.current && !muted) {
      audioRef.current.volume = Math.max(0, volume * (sleepRemaining / 10))
    }
    const t = setTimeout(() => {
      setSleepRemaining((s) => (s !== null ? s - 1 : null))
    }, 1000)
    return () => clearTimeout(t)
  }, [sleepRemaining, volume, muted])

  const baseTheme = THEMES[themeId]
  const currentMood = getMoodForHour(nowDate.getHours())
  const manualAccent = styleAccent ? normalizeHex(styleAccent, '') : ''
  const resolvedColors = manualAccent
    ? { accent: manualAccent, text: lightenHex(manualAccent, 0.28), fg: fgForHex(manualAccent) }
    : moodOn
    ? { accent: currentMood.accent, text: currentMood.text, fg: currentMood.fg }
    : autoColor && dynColors
    ? dynColors
    : { accent: baseTheme.accent, text: baseTheme.text, fg: baseTheme.fg }
  const activeAccent = resolvedColors.accent
  const activeText = resolvedColors.text
  const activeFg = resolvedColors.fg

  const lines = lyricVersions[lyricVerIdx] || []
  const displayTrack = playingTrack ?? results[focusIdx]
  const totalDur = duration > 0 ? duration : displayTrack?.dur || 200
  const progress = Math.min(1, Math.max(0, time / Math.max(1, totalDur)))
  progressRef.current = progress
  const effectiveVol = muted ? 0 : volume
  effectiveVolRef.current = effectiveVol
  const isSidebarShown = themeId !== 4 && themeId !== 9 && sidebarVisible
  const sbClass = isSidebarShown ? '' : ' no-sidebar'

  useEffect(() => {
    if (!themePickerOpen) return
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !themePickerRef.current?.contains(event.target)) {
        setThemePickerOpen(false)
      }
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setThemePickerOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [themePickerOpen])

  const chooseTheme = (nextTheme: ThemeId) => {
    setThemePickerOpen(false)
    if (nextTheme === themeId) return
    setThemeId(nextTheme)
    setThemeSparkleKey((key) => key + 1)
  }

  useEffect(() => {
    const timer = setInterval(() => setNowDate(new Date()), 10000)
    return () => clearInterval(timer)
  }, [])

  // Live Autocomplete Suggestions
  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      setSuggestions([])
      return
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`http://127.0.0.1:45678/suggest?q=${enc(trimmed)}`)
        const list = await res.json()
        const mapped: Track[] = (Array.isArray(list) ? list.slice(0, 7) : []).map(mapRawToTrack)
        setSuggestions(mapped)
      } catch {
        setSuggestions([])
      }
    }, 150)
    return () => clearTimeout(timer)
  }, [query])

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        if (e.key === 'Escape') {
          setSearchModalOpen(false)
          setSuggestions([])
        }
        return
      }
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey
      if (e.key === 'Escape') {
        setSearchModalOpen(false)
        setHelpOpen(false)
        setSyncPopupOpen(false)
        setFxOpen(false)
        return
      }
      // Don't let player shortcuts fire while a full pop-up is covering the stage
      if (settingsOpen || libOpen || helpOpen) return
      if (plain && e.code === 'Space') {
        e.preventDefault()
        togglePlay()
      } else if (plain && e.key === 'ArrowRight') {
        e.preventDefault()
        seekBy(5)
      } else if (plain && e.key === 'ArrowLeft') {
        e.preventDefault()
        seekBy(-5)
      } else if (plain && e.key === 'ArrowUp') {
        e.preventDefault()
        changeVolume(volume + 0.05)
      } else if (plain && e.key === 'ArrowDown') {
        e.preventDefault()
        changeVolume(volume - 0.05)
      } else if (e.key === '/' || (e.ctrlKey && e.key.toLowerCase() === 'f')) {
        e.preventDefault()
        setSearchModalOpen((o) => !o)
      } else if (plain && e.key.toLowerCase() === 'l') {
        setLyricsMode((o) => !o)
      } else if (plain && e.key.toLowerCase() === 'a') {
        cycleAbLoop()
      } else if (plain && e.key.toLowerCase() === 'm') {
        toggleMute()
      } else if (plain && e.key === '?') {
        e.preventDefault()
        setHelpOpen((o) => !o)
      } else if (plain && e.key >= '1' && e.key <= '9') {
        setThemeId(Number(e.key) as ThemeId)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Background Audio Energy / Beat Analyzer (Decoupled from native <audio> to guarantee 100% clean sound)
  useEffect(() => {
    beatMapRef.current = null
    const trackSrc = playingTrack?.src
    if (!trackSrc) return

    let cancelled = false
    fetch(trackSrc)
      .then((res) => {
        if (!res.ok) throw new Error('Fetch stream failed')
        return res.arrayBuffer()
      })
      .then(async (buf) => {
        if (cancelled) return
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
        if (!AudioCtx) return
        const tempCtx = new AudioCtx()
        try {
          const decoded = await tempCtx.decodeAudioData(buf)
          if (cancelled) return
          const sampleRate = decoded.sampleRate
          const channel = decoded.getChannelData(0)
          const stepSec = 0.05 // 50ms window (~20 windows/sec)
          const hop = Math.floor(sampleRate * stepSec)
          const numHops = Math.floor(channel.length / hop)
          const energies = new Float32Array(numHops)

          for (let h = 0; h < numHops; h++) {
            let sum = 0
            const offset = h * hop
            for (let i = 0; i < hop; i += 4) {
              const s = channel[offset + i]
              sum += s * s
            }
            energies[h] = Math.sqrt(sum / (hop / 4))
          }

          const onsets = new Float32Array(numHops)
          let avg = 0
          for (let h = 1; h < numHops - 1; h++) {
            avg = avg * 0.95 + energies[h] * 0.05
            const diff = energies[h] - energies[h - 1]
            const threshold = Math.max(0.025, avg * 0.35)
            if (diff > threshold && energies[h] > avg * 1.4) {
              onsets[h] = Math.min(1, ((diff - threshold) / Math.max(avg, 0.035)) * 0.45)
            }
          }
          beatMapRef.current = { onsets, stepSec }
        } finally {
          tempCtx.close().catch(() => {})
        }
      })
      .catch(() => {
        // Fallback to snappy rhythmic kick model
      })

    return () => {
      cancelled = true
    }
  }, [playingTrack?.id, playingTrack?.src])

  // Main animation loop: keeps crossfade + beat-reactive glows/spectrum moving every frame, while
  // only the clock/progress React state refreshes ~8 times/sec. The heavy visual effects are
  // written straight to the DOM, so playback no longer re-renders the whole UI 24 times a second
  // and switching themes mid-song stays instant.
  useEffect(() => {
    let id = 0
    let lastTimePush = 0
    let lastVisPush = 0

    const tick = () => {
      const now = performance.now()
      const a = audioRef.current
      if (a && now - lastTimePush >= 120) {
        lastTimePush = now
        setTime(a.currentTime)
        if (a.duration && Number.isFinite(a.duration)) {
          setDuration((p) => (p === a.duration ? p : a.duration))
        }
        window.sonix?.publishTrayState({
          title: displayTrack?.title || '',
          artist: displayTrack?.artist || '',
          art: overlayArtUrl(displayTrack?.art || ''),
          playing: playing && !a.paused,
          position: a.currentTime,
          duration: Number.isFinite(a.duration) && a.duration > 0 ? a.duration : totalDur,
          volume,
          muted,
          shuffle,
          repeatMode,
        })
      }

      // A-B loop check (precise while the window is visible; timeupdate covers minimized/occluded)
      enforceAbLoop()

      if (playing && a) {
        const curTime = a.currentTime
        // Crossfade: start blending into the next local-library song shortly before this one ends
        const xf = xfadeRef.current
        if (
          !crossfadingRef.current &&
          xf.sec > 0 &&
          Number.isFinite(a.duration) &&
          a.duration > xf.sec + 2 &&
          curTime >= a.duration - xf.sec &&
          curTime < a.duration - 0.05
        ) {
          xf.start()
        }
        const boost = Math.max(0, bassGain) / 12 // 0 to 1 scaling based on bassGain

        let kick = 0
        if (beatMapRef.current) {
          const { onsets, stepSec } = beatMapRef.current
          const hopIdx = Math.floor(curTime / stepSec)
          if (hopIdx >= 0 && hopIdx < onsets.length) {
            kick = onsets[hopIdx] || 0
          }
        }

        // Instant kick attack, snappy exponential release (~85ms decay)
        if (kick > pulseRef.current) {
          pulseRef.current = Math.min(1, kick)
        } else {
          pulseRef.current = Math.max(0, pulseRef.current * 0.88 - 0.005)
        }

        if (now - lastVisPush >= 42) {
          lastVisPush = now
          const currentPulse = pulseRef.current

          // Generate 28 spectrum bars with wave + kick dynamics
          const bars: number[] = []
          for (let i = 0; i < 28; i++) {
            const freqOffset = i * 0.28
            const wave = Math.sin(curTime * 12 + freqOffset) * 0.25 + 0.5
            const dynamicHeight = Math.round(
              (wave * 0.45 + (i < 10 ? currentPulse * 0.75 * (1 + boost) : currentPulse * 0.25)) * 48
            )
            bars.push(Math.max(6, Math.min(52, dynamicHeight)))
          }
          spectrumBarsRef.current = bars
          syncBeatVars(currentPulse)
          paintSpectrum(bars)
        }
      } else if (pulseRef.current !== 0) {
        pulseRef.current = 0
        spectrumBarsRef.current = IDLE_BARS
        syncBeatVars(0)
        paintSpectrum(IDLE_BARS)
      }

      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [
    playing,
    bassGain,
    displayTrack?.id,
    displayTrack?.title,
    displayTrack?.artist,
    displayTrack?.art,
    totalDur,
    volume,
    muted,
    shuffle,
    repeatMode,
  ])

  // Apply the visualizer CSS variables immediately when their Settings toggles change
  useEffect(() => {
    syncBeatVars(playing ? pulseRef.current : 0)
  }, [beatReactiveGlow, beatBg, artBounceEnabled, liquidAudioReactive, playing])

  // Keep the spectrum in sync when it mounts (Theme 6) or the user seeks while paused
  useEffect(() => {
    paintSpectrum(playing ? spectrumBarsRef.current : IDLE_BARS)
  }, [themeId, lyricsMode, playing, progress])

  useEffect(() => {
    const initialQuery = recentSearches[0] || 'Kordhell Murder In My Mind'
    setQuery(initialQuery)
    runSearch(initialQuery, true)
  }, [])

  useEffect(() => {
    if (displayTrack?.art) {
      extractCoverColor(displayTrack.art).then((c) => {
        if (c) setDynColors(c)
      })
    }
  }, [displayTrack?.art])

  useEffect(() => {
    const id = playingTrack?.id
    const saved = id ? loadSyncOffsets()[id] : undefined
    setOffset(typeof saved === 'number' ? saved : 0)
    if (typeof saved === 'number' && saved !== 0) {
      showToast(`Lyric sync restored (${saved > 0 ? '+' : ''}${saved}s)`)
    }
    setVidFailed(false)
  }, [playingTrack?.id])

  // Save the lyric offset for this song whenever you nudge it
  useEffect(() => {
    const id = playingTrack?.id
    if (!id) return
    const map = loadSyncOffsets()
    delete map[id]
    if (offset !== 0) map[id] = offset
    const keys = Object.keys(map)
    if (keys.length > 500) for (const k of keys.slice(0, keys.length - 500)) delete map[k]
    try {
      localStorage.setItem(LS_SYNC, JSON.stringify(map))
    } catch {}
  }, [offset])

  // ── Media Session API ──
  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    const ms = navigator.mediaSession
    ms.setActionHandler('play', () => { audioRef.current?.play() })
    ms.setActionHandler('pause', () => { audioRef.current?.pause() })
    ms.setActionHandler('previoustrack', () => playPrev())
    ms.setActionHandler('nexttrack', () => playNext())
    ms.setActionHandler('stop', () => { audioRef.current?.pause() })
  }, [])

  useEffect(() => {
    if (!('mediaSession' in navigator) || !playingTrack) return
    navigator.mediaSession.metadata = new MediaMetadata({
      title: playingTrack.title,
      artist: playingTrack.artist,
      album: playingTrack.album || '',
      artwork: playingTrack.art ? [{ src: playingTrack.art, sizes: '512x512', type: 'image/jpeg' }] : [],
    })
  }, [playingTrack?.id])

  useEffect(() => {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'
    }
  }, [playing])

  useEffect(() => {
    let cancelled = false
    setLyricVersions([])
    setLyricVerIdx(0)
    if (playingTrack) {
      const customText = loadCustomLrc()[playingTrack.id]
      const customParsed = customText ? parseLrc(customText) : []
      if (customParsed.length) {
        setLyricVersions([customParsed])
        setLoadingLyrics(false)
      } else {
        setLoadingLyrics(true)
      }
      getLyricsVersions(playingTrack).then((vers) => {
        if (cancelled) return
        const latestCustom = loadCustomLrc()[playingTrack.id]
        const latestParsed = latestCustom ? parseLrc(latestCustom) : []
        const merged = latestParsed.length ? [latestParsed, ...vers] : vers
        setLyricVersions(merged)
        setLoadingLyrics(false)
      })
    }
    return () => {
      cancelled = true
    }
  }, [playingTrack?.id])

  async function importYouTubePlaylist(rawUrl: string, saveAsPlaylist = true) {
    const trimmed = rawUrl.trim()
    if (!trimmed) return showToast('Paste a public YouTube playlist link first')
    setYtPlLoading(true)
    setMsg('Loading YouTube playlist…')
    try {
      const res = await fetch(`http://127.0.0.1:45678/playlist?url=${encodeURIComponent(trimmed)}`)
      const data = await res.json()
      if (!data?.ok || !Array.isArray(data.tracks) || !data.tracks.length) {
        const err = data?.error || 'No playable tracks found (make sure the playlist is public).'
        setMsg(err)
        showToast(err)
        return null
      }
      const mapped: Track[] = data.tracks.map(mapRawToTrack)
      setResults(mapped)
      setFocusIdx(0)
      setSidebarTab('queue')
      setLyricsMode(false)
      setSearchModalOpen(false)
      if (saveAsPlaylist) {
        const name = String(data.title || 'YouTube Playlist').trim()
        const np: Playlist = { id: `pl-yt-${Date.now()}`, name, tracks: mapped }
        setPlaylists((cur) => [np, ...cur])
        showToast(`Imported "${name}" (${mapped.length} songs) from YouTube!`)
      } else {
        showToast(`Loaded "${data.title || 'YouTube Playlist'}" (${mapped.length} songs)`)
      }
      setMsg('')
      setYtPlUrl('')
      return mapped
    } catch {
      const err = 'Could not fetch playlist — check connection.'
      setMsg(err)
      showToast(err)
      return null
    } finally {
      setYtPlLoading(false)
    }
  }

  async function runSearch(q: string, isInitial = false) {
    const trimmed = q.trim()
    if (!trimmed) return
    if (!isInitial && /youtube\.com|youtu\.be/i.test(trimmed) && /[?&]list=/i.test(trimmed)) {
      await importYouTubePlaylist(trimmed, true)
      return
    }
    const seq = ++searchSeqRef.current
    setSuggestions([])
    setSearchFocused(false)
    setSidebarTab('queue')
    setSearching(true)
    setMsg('Searching YouTube Music…')

    setRecentSearches((prev) => [trimmed, ...prev.filter((item) => item.toLowerCase() !== trimmed.toLowerCase())].slice(0, 8))

    try {
      const list = await searchCatalog(trimmed)
      if (seq !== searchSeqRef.current) return
      setResults(list)
      setFocusIdx(0)
      if (!isInitial) {
        setLyricsMode(false)
        setSearchModalOpen(false)
      }
      if (isInitial && list[0]) {
        setPlayingTrack(list[0])
      }
      setMsg(list.length ? '' : 'No songs found.')
    } catch {
      if (seq !== searchSeqRef.current) return
      setMsg('Search failed — check connection.')
    } finally {
      if (seq === searchSeqRef.current) setSearching(false)
    }
  }

  // ── Crossfade helpers: only local-library files, blob files and previews ──
  function stopFadeTail() {
    if (fadeTimerRef.current !== null) {
      window.clearInterval(fadeTimerRef.current)
      fadeTimerRef.current = null
    }
    const f = fadeAudioRef.current
    if (f) {
      try {
        f.pause()
        f.removeAttribute('src')
        f.load()
      } catch {}
      fadeAudioRef.current = null
    }
    crossfadingRef.current = false
  }

  function computeAutoNext(): { track: Track; index: number } | null {
    if (repeatMode === 'one') return null
    const list = activeSidebarList.length ? activeSidebarList : results
    if (!list.length || !playingTrack) return null
    const curIdx = list.findIndex((r) => r.id === playingTrack.id)
    if (curIdx === -1) return null
    if (shuffle && list.length > 1) {
      let randIdx = curIdx
      while (randIdx === curIdx) randIdx = Math.floor(Math.random() * list.length)
      return { track: list[randIdx], index: randIdx }
    }
    if (curIdx >= list.length - 1) {
      if (repeatMode === 'all') return { track: list[0], index: 0 }
      return null
    }
    return { track: list[curIdx + 1], index: curIdx + 1 }
  }

  function clearGaplessPreload() {
    const preloaded = gaplessTrackRef.current
    gaplessTrackRef.current = null
    if (!preloaded || preloaded.audio === audioRef.current) return
    preloaded.audio.pause()
    preloaded.audio.removeAttribute('src')
    preloaded.audio.load()
  }

  useEffect(() => {
    const active = audioRef.current
    const standby = active === primaryAudioRef.current
      ? secondaryAudioRef.current
      : primaryAudioRef.current
    const next = gaplessPlayback && crossfade === 0 && isGaplessEligible(playingTrack)
      ? computeAutoNext()
      : null

    if (!standby || !next || !isGaplessEligible(next.track) || next.track.id === playingTrack?.id) {
      clearGaplessPreload()
      return
    }

    const existing = gaplessTrackRef.current
    if (existing?.audio === standby && existing.track.id === next.track.id) return
    clearGaplessPreload()
    standby.crossOrigin = 'anonymous'
    standby.preload = 'auto'
    standby.src = next.track.src
    gaplessTrackRef.current = { ...next, audio: standby }
    ensureWebAudioGraph(standby)
    standby.load()
  }, [
    gaplessPlayback,
    crossfade,
    playingTrack?.id,
    focusIdx,
    shuffle,
    repeatMode,
    sidebarTab,
    results,
    likedTracks,
  ])

  function startPreloadedTrack() {
    const next = gaplessTrackRef.current
    const outgoing = audioRef.current
    if (
      !gaplessPlayback ||
      crossfade !== 0 ||
      !next ||
      !outgoing ||
      next.audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA
    ) return false

    audioRef.current = next.audio
    gaplessTrackRef.current = null
    next.audio.volume = muted ? 0 : volume
    next.audio.playbackRate = playbackSpeed
    ;(next.audio as any).preservesPitch = preservePitch
    setPlayingTrack(next.track)
    setFocusIdx(next.index)
    setStarted(true)
    setLoadingAudio(true)
    setTime(0)
    setDuration(next.audio.duration || next.track.dur)
    setMsg('')
    lastFmListenRef.current = {
      trackId: next.track.id,
      lastPosition: 0,
      listenedSeconds: 0,
      timestamp: Math.floor(Date.now() / 1000),
      submitted: false,
    }
    outgoing.pause()
    outgoing.removeAttribute('src')
    outgoing.load()
    next.audio.play()
      .then(() => {
        setLoadingAudio(false)
        recordPlay(next.track)
      })
      .catch(() => {
        setLoadingAudio(false)
        setMsg('Could not start the preloaded track.')
        void playTrack(next.track, next.index)
      })
    return true
  }

  function advancePlaybackAfterEnded() {
    if (startPreloadedTrack()) return
    const preloaded = gaplessTrackRef.current
    if (gaplessPlayback && crossfade === 0 && preloaded) {
      void playTrack(preloaded.track, preloaded.index)
      return
    }
    void playNext(true)
  }

  function startCrossfade() {
    const a = audioRef.current
    const cur = playingTrack
    const sec = crossfade
    if (!a || !cur || crossfadingRef.current || sec <= 0) return
    if (!isCrossfadeEligible(cur)) return
    const remaining = (a.duration || 0) - a.currentTime
    if (!(remaining > 0) || remaining > sec + 0.8) return
    const nx = computeAutoNext()
    if (!nx || nx.track.id === cur.id || !isCrossfadeEligible(nx.track)) return
    // Park the outgoing song on a second Audio element so its tail can fade out
    stopFadeTail()
    const tail = new Audio()
    ensureWebAudioGraph(tail)
    tail.src = a.currentSrc || a.src
    try {
      tail.currentTime = a.currentTime
    } catch {}
    tail.volume = a.volume
    tail.playbackRate = a.playbackRate
    ;(tail as any).preservesPitch = (a as any).preservesPitch
    if (outputDeviceId && (tail as any).setSinkId) {
      ;(tail as any).setSinkId(outputDeviceId).catch(() => {})
    }
    fadeAudioRef.current = tail
    crossfadingRef.current = true
    tail.play().catch(() => {})
    playTrack(nx.track, nx.index, {
      fadeInSec: sec,
      tail,
      fadeOutSec: Math.min(sec, Math.max(0.6, remaining)),
    })
  }

  function clearPlayHistory() {
    setPlayStats({ plays: {}, recent: [] })
    lastCountedRef.current = null
    try {
      localStorage.removeItem(LS_PLAY_STATS)
    } catch {}
    showToast('Play history cleared')
  }

  // Record a listen in the play-history store (called once real playback starts)
  function recordPlay(t: Track) {
    const now = Date.now()
    // Taps on the same track within 5s (double-click, retry) count once
    if (lastCountedRef.current && lastCountedRef.current.id === t.id && now - lastCountedRef.current.at < 5000) return
    lastCountedRef.current = { id: t.id, at: now }
    setPlayStats((s) => {
      const plays = { ...s.plays }
      const e = plays[t.id]
      plays[t.id] = { n: (e?.n ?? 0) + 1, last: now }
      const snap = sanitizeSnapshot(t)
      const recent = [snap, ...s.recent.filter((r) => r.id !== t.id)].slice(0, 60)
      const next = { plays, recent }
      try {
        localStorage.setItem(LS_PLAY_STATS, JSON.stringify(next))
      } catch {}
      return next
    })
    setWrappedLog((wl) => {
      const next = recordWrappedPlay(wl, t)
      saveWrappedLog(next)
      return next
    })
  }

  function playTrack(
    t: Track,
    idx?: number,
    xfade?: { fadeInSec: number; tail: HTMLAudioElement; fadeOutSec: number }
  ) {
    let a = audioRef.current
    if (!a || !t) return
    let alreadyPreloaded = false
    const preloaded = gaplessTrackRef.current
    if (
      !xfade &&
      gaplessPlayback &&
      crossfade === 0 &&
      preloaded?.track.id === t.id
    ) {
      const outgoing = a
      a = preloaded.audio
      audioRef.current = a
      gaplessTrackRef.current = null
      outgoing.pause()
      outgoing.removeAttribute('src')
      outgoing.load()
      alreadyPreloaded = true
    } else {
      clearGaplessPreload()
    }
    ensureWebAudioGraph(a)
    if (audioCtxRef.current?.state === 'suspended') {
      void audioCtxRef.current.resume()
    }
    // A manual song change ends any fade that is still running
    if (fadeTimerRef.current !== null) {
      window.clearInterval(fadeTimerRef.current)
      fadeTimerRef.current = null
    }
    if (!xfade) stopFadeTail()
    setSuggestions([])
    if (abLoop.a !== null || abLoop.b !== null) setAbLoop({ a: null, b: null })
    const targetIdx = typeof idx === 'number' ? idx : results.findIndex((r) => r.id === t.id)
    if (targetIdx !== -1) setFocusIdx(targetIdx)
    setPlayingTrack(t)
    lastFmListenRef.current = {
      trackId: t.id,
      lastPosition: 0,
      listenedSeconds: 0,
      timestamp: Math.floor(Date.now() / 1000),
      submitted: false,
    }
    setStarted(true)
    setLoadingAudio(true)
    setMsg('Loading full stream…')
    if (!alreadyPreloaded) a.src = t.src
    const fadeInMs = xfade ? Math.max(300, xfade.fadeInSec * 1000) : 0
    a.volume = xfade ? 0 : muted ? 0 : volume
    a.playbackRate = playbackSpeed
    const rs = resumeAtRef.current
    resumeAtRef.current = null
    if (rs && rs.id === t.id && rs.time > 3) {
      const seekOnce = () => {
        a.removeEventListener('loadedmetadata', seekOnce)
        if (!a.duration || rs.time < a.duration - 3) {
          try {
            a.currentTime = rs.time
          } catch {}
        }
      }
      a.addEventListener('loadedmetadata', seekOnce)
    }
    a.play()
      .then(() => {
        setLoadingAudio(false)
        setMsg('')
        recordPlay(t)
      })
      .catch(() => {
        setLoadingAudio(false)
        setMsg('Could not play stream.')
      })
    if (xfade) {
      const tail = xfade.tail
      const startOut = tail.volume
      const outMs = Math.max(300, xfade.fadeOutSec * 1000)
      const t0 = performance.now()
      const step = () => {
        const elapsed = performance.now() - t0
        const pIn = Math.min(1, elapsed / fadeInMs)
        const pOut = Math.min(1, elapsed / outMs)
        a.volume = Math.max(0, Math.min(1, effectiveVolRef.current * pIn))
        tail.volume = Math.max(0, Math.min(1, startOut * (1 - pOut)))
        if (pIn >= 1 && pOut >= 1) {
          if (fadeTimerRef.current !== null) {
            window.clearInterval(fadeTimerRef.current)
            fadeTimerRef.current = null
          }
          a.volume = effectiveVolRef.current
          try {
            tail.pause()
            tail.removeAttribute('src')
            tail.load()
          } catch {}
          if (fadeAudioRef.current === tail) fadeAudioRef.current = null
          crossfadingRef.current = false
        }
      }
      fadeTimerRef.current = window.setInterval(step, 40)
      step()
    }
  }

  // Fetch Endless Auto-Radio Tracks for current song
  async function fetchRadioMixForCurrent(autoPlayFirst = false) {
    const seed = playingTrack ?? results[focusIdx]
    if (!seed) return
    showToast(`Building Endless Radio Mix for "${seed.title}"…`)
    try {
      const param = seed.videoId
        ? `id=${enc(seed.videoId)}`
        : `q=${enc(`${seed.artist} ${seed.title}`)}`
      const res = await fetch(`http://127.0.0.1:45678/radio?${param}`)
      const list = await res.json()
      if (Array.isArray(list) && list.length > 0) {
        const mapped = list.map(mapRawToTrack)
        setResults((prev) => {
          const seen = new Set(prev.map((x) => x.id))
          const fresh = mapped.filter((x) => !seen.has(x.id))
          return [...prev, ...fresh]
        })
        showToast(`Added ${mapped.length} radio tracks to your queue!`)
        if (autoPlayFirst && mapped[0]) {
          playTrack(mapped[0])
        }
      } else {
        showToast('Could not find radio mix for this track.')
      }
    } catch {
      showToast('Radio mix request failed.')
    }
  }

  // 1-Click Offline Track Download to the offline library
  async function downloadCurrentTrack() {
    const target = displayTrack
    if (!target || downloadingTrack) return
    setDownloadingTrack(true)
    setDownloadProgress({ phase: 'resolving', percent: null, received: 0, total: null })
    showToast(`Saving "${target.title}" to offline library…`)
    const jobId = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    const progressUrl = `http://127.0.0.1:45678/download-progress?id=${enc(jobId)}`
    let progressPollInFlight = false
    const pollDownloadProgress = async () => {
      if (progressPollInFlight) return
      progressPollInFlight = true
      try {
        const progressRes = await fetch(progressUrl)
        if (progressRes.ok) {
          const progress = await progressRes.json()
          if (progress.phase === 'resolving' || progress.phase === 'downloading') {
            setDownloadProgress(progress)
          }
        }
      } catch {
        // The download request reports the actionable error if the local service is unavailable.
      } finally {
        progressPollInFlight = false
      }
    }
    const progressTimer = window.setInterval(() => void pollDownloadProgress(), 250)
    try {
      const qParam = `${target.artist} - ${target.title}`
      const res = await fetch(
        `http://127.0.0.1:45678/download?q=${enc(qParam)}&id=${enc(target.videoId || '')}&title=${enc(qParam)}&job=${enc(jobId)}`
      )
      const data = await res.json()
      if (data.ok) {
        setDownloadsFolder(data.folder)
        showToast(`Saved "${data.file}" to Offline Library!`)
      } else {
        showToast(`Download failed: ${data.error || 'Unknown error'}`)
      }
    } catch {
      showToast('Download failed — check local server.')
    } finally {
      window.clearInterval(progressTimer)
      setDownloadingTrack(false)
      setDownloadProgress(null)
    }
  }

  // Handle Local File Drag-and-Drop or File Picker (.mp3/.wav/.m4a, .mp4/.webm, .jpg/.png, .lrc)
  function handleLocalFiles(files: FileList | null) {
    if (!files || !files.length) return
    const newTracks: Track[] = []

    Array.from(files).forEach((file) => {
      if (/\.lrc$/i.test(file.name)) {
        handleLrcFile(file)
        return
      }
      const objUrl = URL.createObjectURL(file)
      if (file.type.startsWith('video/') || /\.(mp4|webm|mkv)$/i.test(file.name)) {
        setCustomVideoUrl(objUrl)
        setVideoMode(true)
        setVidFailed(false)
        showToast(`Loaded custom video loop: ${file.name}`)
      } else if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(file.name)) {
        if (playingTrack) {
          setPlayingTrack({ ...playingTrack, art: objUrl })
        }
        showToast(`Loaded custom cover art: ${file.name}`)
      } else if (file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|flac)$/i.test(file.name)) {
        const cleanName = file.name.replace(/\.[^/.]+$/, '')
        const parts = cleanName.includes(' - ') ? cleanName.split(' - ') : ['Local Studio', cleanName]
        const t: Track = {
          id: `local-${Date.now()}-${Math.random()}`,
          title: parts.slice(1).join(' - ').trim() || cleanName,
          artist: parts[0].trim() || 'Local Artist',
          album: 'Local Studio',
          art: displayTrack?.art || 'https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?w=600&q=80',
          src: objUrl,
          vidSrc: customVideoUrl || displayTrack?.vidSrc || '',
          dur: 200,
        }
        newTracks.push(t)
      }
    })

    if (newTracks.length > 0) {
      setResults((prev) => [...newTracks, ...prev])
      setFocusIdx(0)
      playTrack(newTracks[0], 0)
      showToast(`Playing local track: ${newTracks[0].title}`)
    }
  }

  // Check GitHub Releases API for Future Updates
  async function checkForGitHubUpdates() {
    setUpdateStatus('checking')
    setUpdateDlPct(null)
    setUpdateDlPath('')
    try {
      const res = await fetch(`https://api.github.com/repos/${ghRepo.trim()}/releases/latest`)
      if (!res.ok) {
        if (res.status === 404) {
          setUpdateStatus('latest')
          return
        }
        throw new Error('GitHub API error')
      }
      const data = await res.json()
      const latestTag = String(data.tag_name || 'v1.0.0').replace(/^v/i, '')
      const exeAsset = (data.assets || []).find((a: any) =>
        /\.(exe|msi|zip)$/i.test(a.name || '')
      )
      setLatestRelease({
        tag: data.tag_name || `v${latestTag}`,
        notes: data.body || 'Bug fixes and performance improvements.',
        url: data.html_url || `https://github.com/${ghRepo}/releases`,
        exeUrl: exeAsset?.browser_download_url,
      })

      if (isVersionNewer(latestTag, APP_VERSION)) {
        setUpdateStatus('available')
        setUpdatePromptOpen(true)
      } else {
        setUpdateStatus('latest')
      }
    } catch {
      setUpdateStatus('error')
    }
  }

  useEffect(() => {
    void checkForGitHubUpdates()
  }, [])

  async function downloadUpdateInApp() {
    if (!latestRelease?.exeUrl || !window.sonix?.downloadUpdate) {
      if (latestRelease) sendWindowCmd('open-url', latestRelease.exeUrl || latestRelease.url)
      return
    }
    setUpdateDlPct(0)
    const res = await window.sonix.downloadUpdate(
      latestRelease.exeUrl,
      `SoniX-Setup-${latestRelease.tag}.exe`
    )
    if (res?.ok && res.filePath) {
      setUpdateDlPath(res.filePath)
      setUpdateDlPct(100)
      showToast('Update downloaded — click Launch Installer to update!')
    } else if (res?.error === 'Canceled') {
      setUpdateDlPct(null)
      showToast('Update download canceled')
    } else {
      setUpdateDlPct(null)
      showToast(`Update download failed: ${res?.error || 'Error'}`)
    }
  }

  async function installDownloadedUpdate() {
    if (!updateDlPath || !window.sonix?.installUpdate) return
    const res = await window.sonix.installUpdate(updateDlPath)
    if (!res?.ok) {
      showToast(`Could not launch installer: ${res?.error || 'Unknown error'}`)
    } else {
      showToast('Launching SoniX installer…')
    }
  }

  function sendWindowCmd(action: string, extraUrl?: string) {
    fetch(
      `http://127.0.0.1:45678/window?action=${enc(action)}${extraUrl ? `&url=${enc(extraUrl)}` : ''}`
    ).catch(() => {})
  }

  function togglePlay() {
    const a = audioRef.current
    if (!a) return
    ensureWebAudioGraph()
    if (audioCtxRef.current?.state === 'suspended') {
      audioCtxRef.current.resume()
    }
    const target = playingTrack ?? results[focusIdx]
    if (!started && target) {
      return playTrack(target, focusIdx)
    }
    a.paused ? a.play() : a.pause()
  }

  function playPrev() {
    const list = activeSidebarList.length ? activeSidebarList : results
    if (!list.length) return
    const curIdx = playingTrack ? list.findIndex((r) => r.id === playingTrack.id) : focusIdx
    if (shuffle && list.length > 1) {
      let randIdx = curIdx
      while (randIdx === curIdx) {
        randIdx = Math.floor(Math.random() * list.length)
      }
      playTrack(list[randIdx], randIdx)
      return
    }
    const nextIdx = curIdx > 0 ? curIdx - 1 : list.length - 1
    playTrack(list[nextIdx], nextIdx)
  }

  async function playNext(autoAdvance = false) {
    const list = activeSidebarList.length ? activeSidebarList : results
    if (!list.length) return
    if (autoAdvance && repeatMode === 'one' && playingTrack) {
      const a = audioRef.current
      if (a) {
        a.currentTime = 0
        lastFmListenRef.current = {
          trackId: playingTrack.id,
          lastPosition: 0,
          listenedSeconds: 0,
          timestamp: Math.floor(Date.now() / 1000),
          submitted: false,
        }
        a.play()
        return
      }
    }
    const curIdx = playingTrack ? list.findIndex((r) => r.id === playingTrack.id) : focusIdx
    if (shuffle && list.length > 1) {
      let randIdx = curIdx
      while (randIdx === curIdx) {
        randIdx = Math.floor(Math.random() * list.length)
      }
      playTrack(list[randIdx], randIdx)
      return
    }

    // If at the end of the queue and Endless Auto-Radio is ON, fetch & play matching radio mix!
    if (curIdx >= list.length - 1) {
      if (autoAdvance && autoRadio && !playingTrack?.id.startsWith('lib:')) {
        await fetchRadioMixForCurrent(true)
        return
      }
      if (autoAdvance && repeatMode === 'off') {
        setPlaying(false)
        return
      }
    }

    const nextIdx = curIdx + 1 < list.length ? curIdx + 1 : 0
    playTrack(list[nextIdx], nextIdx)
  }

  function cycleRepeatMode() {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'))
  }

  // Pre-warm the next YouTube stream ~15s before the current track ends so crossfade starts immediately
  useEffect(() => {
    if (crossfade <= 0 || !playing || !playingTrack || !duration) return
    const rem = duration - time
    if (rem > Math.max(crossfade + 12, 16) || rem <= 0.5) return
    const nx = computeAutoNext()
    if (!nx || nx.track.id === playingTrack.id) return
    const s = nx.track.src || ''
    if (!s.startsWith('http://127.0.0.1:45678/yt')) return
    if (ytPrewarmedRef.current === nx.track.id) return
    ytPrewarmedRef.current = nx.track.id
    const ctl = new AbortController()
    fetch(s, { headers: { Range: 'bytes=0-65535' }, signal: ctl.signal }).catch(() => {})
    return () => ctl.abort()
  }, [Math.floor(time), duration, crossfade, playing, playingTrack?.id])

  // Apply per-track trim start when a track begins
  useEffect(() => {
    const t = playingTrack
    const a = audioRef.current
    if (!t || !a) return
    const tr = trimsRef.current[t.id]
    if (!tr || !tr.start || tr.start <= 0) return
    const onMeta = () => {
      if (a.currentTime < tr.start - 0.5) {
        try { a.currentTime = tr.start } catch {}
      }
    }
    a.addEventListener('loadedmetadata', onMeta, { once: true })
    if (a.readyState >= 1) onMeta()
    return () => a.removeEventListener('loadedmetadata', onMeta)
  }, [playingTrack?.id])

  // Jump back to A as soon as playback reaches B, and enforce per-track outro trim.
  function enforceAbLoop() {
    const a = audioRef.current
    if (!a || a.paused || crossfadingRef.current) return
    const ab = abLoopRef.current
    if (ab.a !== null && ab.b !== null && a.currentTime >= ab.b) {
      try {
        a.currentTime = ab.a
      } catch {}
      return
    }
    const cur = playingTrack
    if (cur) {
      const tr = trimsRef.current[cur.id]
      if (tr && tr.end !== null && tr.end > 0 && a.currentTime >= tr.end) {
        playNext(true)
      }
    }
  }

  function cycleAbLoop() {
    const a = audioRef.current
    if (!a) return
    setAbLoop((cur) => {
      if (cur.a === null) {
        showToast(`Loop start A set at ${fmtPad(a.currentTime)}`)
        return { a: a.currentTime, b: null }
      }
      if (cur.b === null) {
        if (a.currentTime <= cur.a + 0.5) {
          showToast('Loop end must come after the start — A cleared')
          return { a: null, b: null }
        }
        showToast(`Looping ${fmtPad(cur.a)} → ${fmtPad(a.currentTime)}`)
        return { a: cur.a, b: a.currentTime }
      }
      showToast('A-B loop cleared')
      return { a: null, b: null }
    })
  }

  function cycleSleepTimer() {
    setSleepRemaining((prev) => {
      if (prev === null) return 15 * 60
      if (prev > 30 * 60) return null
      if (prev > 15 * 60) return 60 * 60
      return 30 * 60
    })
  }

  function seekTo(ratio: number) {
    const a = audioRef.current
    if (!a || !totalDur) return
    a.currentTime = Math.max(0, Math.min(totalDur, ratio * totalDur))
    setTime(a.currentTime)
  }

  function seekBy(deltaSec: number) {
    const a = audioRef.current
    if (!a) return
    const dur = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : totalDur
    const next = Math.max(0, Math.min(dur, a.currentTime + deltaSec))
    try {
      a.currentTime = next
    } catch {}
    setTime(next)
  }

  function changeVolume(newVol: number) {
    const v = Math.max(0, Math.min(1, newVol))
    setVolume(v)
    setMuted(v === 0)
    if (audioRef.current) audioRef.current.volume = v
  }

  function toggleMute() {
    const nextMute = !muted
    setMuted(nextMute)
    if (audioRef.current) audioRef.current.volume = nextMute ? 0 : volume
  }

  function toggleLike(t?: Track | null) {
    if (!t) return
    const isNowLiked = !likedIds[t.id]
    setLikedIds((prev) => ({ ...prev, [t.id]: isNowLiked }))
    setLikedTracks((prev) => {
      if (isNowLiked) {
        return [t, ...prev.filter((item) => item.id !== t.id)]
      } else {
        return prev.filter((item) => item.id !== t.id)
      }
    })
  }

  function playTrackList(list: Track[], index: number, shuffled = false) {
    if (!list.length) return
    let queue = list.slice(0, 500)
    let startIdx = Math.max(0, Math.min(queue.length - 1, index))
    if (shuffled) {
      for (let i = queue.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[queue[i], queue[j]] = [queue[j], queue[i]]
      }
      startIdx = 0
    }
    setSidebarTab('queue')
    setResults(queue)
    setFocusIdx(startIdx)
    setLibOpen(false)
    playTrack(queue[startIdx], startIdx)
  }

  // ── Playlists (saved in localStorage as full track objects) ──
  function autoPlaylistName() {
    const names = new Set(playlists.map((p) => p.name.trim().toLowerCase()))
    let n = playlists.length + 1
    while (names.has(`playlist ${n}`)) n++
    return `Playlist ${n}`
  }
  function makePlaylistId() {
    return `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
  }
  function createPlaylist(name?: string, firstTrack?: Track): string {
    const clean = (name ?? '').trim() || autoPlaylistName()
    const pl: Playlist = { id: makePlaylistId(), name: clean, tracks: firstTrack ? [firstTrack] : [] }
    setPlaylists((prev) => [...prev, pl])
    return pl.id
  }
  function createPlaylistFromInput() {
    const clean = newPlaylistName.trim()
    if (!clean) {
      showToast('Type a name for the new playlist first')
      return
    }
    if (playlists.some((p) => p.name.trim().toLowerCase() === clean.toLowerCase())) {
      showToast(`A playlist called "${clean}" already exists`)
      return
    }
    createPlaylist(clean)
    setNewPlaylistName('')
    showToast(`Created playlist "${clean}"`)
  }
  function renamePlaylist(id: string, rawName: string) {
    const name = rawName.trim()
    if (!name) return
    setPlaylists((prev) => prev.map((p) => (p.id === id ? { ...p, name } : p)))
  }
  function commitPlaylistRename() {
    if (!editingPlaylistId) return
    const name = editingPlaylistName.trim()
    if (name) renamePlaylist(editingPlaylistId, name)
    setEditingPlaylistId(null)
  }
  function deletePlaylist(id: string) {
    const hit = playlists.find((p) => p.id === id)
    if (!hit) return
    setPlaylists((prev) => prev.filter((p) => p.id !== id))
    if (openPlaylistId === id) setOpenPlaylistId(null)
    if (editingPlaylistId === id) setEditingPlaylistId(null)
    if (rowMenu?.playlistId === id) closeRowMenu()
    setPendingDeleteId(null)
    showToast(`Deleted playlist "${hit.name}"`)
  }
  function addTrackToPlaylist(plId: string, t: Track): boolean {
    const pl = playlists.find((p) => p.id === plId)
    if (!pl) return false
    if (pl.tracks.some((x) => x.id === t.id)) {
      showToast(`"${t.title}" is already in "${pl.name}"`)
      return false
    }
    setPlaylists((prev) => prev.map((p) => (p.id === plId ? { ...p, tracks: [...p.tracks, t] } : p)))
    showToast(`Added "${t.title}" to "${pl.name}"`)
    return true
  }
  function addTrackToNewPlaylist(t: Track): string {
    const name = autoPlaylistName()
    const pl: Playlist = { id: makePlaylistId(), name, tracks: [t] }
    setPlaylists((prev) => [...prev, pl])
    showToast(`Created "${name}" with "${t.title}"`)
    return pl.id
  }
  function removeTrackFromPlaylist(plId: string, trackId: string) {
    setPlaylists((prev) =>
      prev.map((p) => (p.id === plId ? { ...p, tracks: p.tracks.filter((x) => x.id !== trackId) } : p))
    )
  }
  function reorderPlaylistTracks(plId: string, from: number, to: number) {
    if (from === to) return
    setPlaylists((prev) =>
      prev.map((p) => {
        if (p.id !== plId) return p
        if (from < 0 || to < 0 || from >= p.tracks.length || to >= p.tracks.length) return p
        const tracks = p.tracks.slice()
        const [item] = tracks.splice(from, 1)
        tracks.splice(to, 0, item)
        return { ...p, tracks }
      })
    )
  }
  function reorderPlaylists(from: number, to: number) {
    if (from === to) return
    setPlaylists((prev) => {
      if (from < 0 || to < 0 || from >= prev.length || to >= prev.length) return prev
      const next = prev.slice()
      const [item] = next.splice(from, 1)
      next.splice(to, 0, item)
      return next
    })
  }
  function playPlaylist(pl: Playlist, shuffled = false) {
    if (!pl.tracks.length) {
      showToast('This playlist is empty')
      return
    }
    playTrackList(pl.tracks, 0, shuffled)
    showToast(`${shuffled ? 'Shuffling' : 'Playing'} playlist "${pl.name}"`)
  }

  // ── Queue editing ──
  function endRowDrag() {
    rowDragRef.current = null
    setRowDrag(null)
  }
  function moveQueueItem(from: number, to: number) {
    const list = results
    const item = list[from]
    if (!item || from === to) return
    if (playingTrack?.id === item.id) {
      showToast("The song that's playing stays in place")
      return
    }
    const clampedTo = Math.max(0, Math.min(list.length - 1, to))
    if (clampedTo === from) return
    const next = list.slice()
    next.splice(from, 1)
    next.splice(clampedTo, 0, item)
    const focusId = list[focusIdx]?.id
    setResults(next)
    if (focusId) {
      const fi = next.findIndex((r) => r.id === focusId)
      if (fi >= 0) setFocusIdx(fi)
    }
  }
  function addToQueueEnd(t: Track) {
    if (results.some((r) => r.id === t.id)) {
      showToast(`"${t.title}" is already in the queue`)
      return
    }
    setResults((prev) => [...prev, t])
    showToast(`Added "${t.title}" to the queue`)
  }
  function putNextInQueue(t: Track) {
    if (playingTrack?.id === t.id) {
      showToast('That song is already playing')
      return
    }
    const without = results.filter((r) => r.id !== t.id)
    const cur = playingTrack ? without.findIndex((r) => r.id === playingTrack.id) : -1
    const at = cur >= 0 ? cur + 1 : 0
    const next = [...without.slice(0, at), t, ...without.slice(at)]
    const focusId = results[focusIdx]?.id
    setResults(next)
    if (focusId) {
      const fi = next.findIndex((r) => r.id === focusId)
      if (fi >= 0) setFocusIdx(fi)
      else setFocusIdx(Math.min(at, next.length - 1))
    } else {
      setFocusIdx(at)
    }
    showToast(`Playing next: "${t.title}"`)
  }
  function removeFromQueue(t: Track) {
    if (playingTrack?.id === t.id) {
      showToast("Can't remove the song that's playing")
      return
    }
    const idx = results.findIndex((r) => r.id === t.id)
    if (idx < 0) return
    const next = results.filter((r) => r.id !== t.id)
    const focusId = results[focusIdx]?.id
    setResults(next)
    if (focusId && focusId !== t.id) {
      const fi = next.findIndex((r) => r.id === focusId)
      if (fi >= 0) setFocusIdx(fi)
    } else {
      setFocusIdx(Math.max(0, Math.min(idx, next.length - 1)))
    }
    showToast(`Removed "${t.title}" from the queue`)
  }

  // ── Row options menu (rendered at stage root so the tilted sidebar never clips it) ──
  function openRowMenuAt(x: number, y: number, track: Track, source: RowMenuSource, playlistId?: string) {
    const xPos = Math.max(8, Math.min(x, window.innerWidth - 244))
    const yPos = Math.max(8, Math.min(y, window.innerHeight - 336))
    setRowMenu({ x: xPos, y: yPos, track, source, playlistId })
    setRowSubOpen(false)
  }
  function openRowMenu(e: React.MouseEvent, track: Track, source: RowMenuSource, playlistId?: string) {
    e.preventDefault()
    e.stopPropagation()
    openRowMenuAt(e.clientX, e.clientY, track, source, playlistId)
  }
  function closeRowMenu() {
    setRowMenu(null)
    setRowSubOpen(false)
  }
  const libMenuRef = useRef<(e: React.MouseEvent, l: LibTrack) => void>(() => {})
  libMenuRef.current = (e, l) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    openRowMenuAt(Math.min(r.left, window.innerWidth - 250), r.bottom + 4, libToTrack(l), 'library')
  }
  const onLibMenu = useCallback((e: React.MouseEvent, l: LibTrack) => libMenuRef.current(e, l), [])

  // ── Custom .lrc lyrics (stored per song in ibaila-custom-lrc) ──
  function saveCustomLrc(track: Track, text: string) {
    const parsed = parseLrc(text)
    if (!parsed.length) {
      showToast('That .lrc file has no timed lyric lines like [00:12.34]')
      return
    }
    const map = loadCustomLrc()
    map[track.id] = text
    const keys = Object.keys(map)
    if (keys.length > 300) for (const k of keys.slice(0, keys.length - 300)) delete map[k]
    try {
      localStorage.setItem(LS_CUSTOM_LRC, JSON.stringify(map))
    } catch {}
    const sig = parsed.map((l) => l.text).join('|')
    setLyricVersions((prev) => {
      const rest = prev.filter((v) => v.map((l) => l.text).join('|') !== sig)
      return [parsed, ...rest]
    })
    setLyricVerIdx(0)
    setLoadingLyrics(false)
    showToast(`Custom lyrics loaded for "${track.title}"`)
  }
  async function handleLrcFile(file: File) {
    const target = playingTrack ?? displayTrack
    if (!target) {
      showToast('Play or select a song first, then drop its .lrc file')
      return
    }
    try {
      const text = await file.text()
      saveCustomLrc(target, text)
    } catch {
      showToast('Could not read that .lrc file')
    }
  }

  function cycleOtherLyrics() {
    if (lyricVersions.length > 1) {
      setLyricVerIdx((i) => (i + 1) % lyricVersions.length)
    } else {
      setOffset((o) => Number((o + 0.5).toFixed(1)))
    }
  }

  function handleStageWheel(e: React.WheelEvent) {
    if (!results.length) return
    if ((e.target as HTMLElement)?.closest('.tilted-sidebar')) return
    if ((e.target as HTMLElement)?.closest('.sug-dropdown')) return
    if ((e.target as HTMLElement)?.closest('.bento-queue-list')) return
    if ((e.target as HTMLElement)?.closest('.studio-modal-card')) return
    if (e.deltaY > 12) {
      setFocusIdx((i) => Math.min(results.length - 1, i + 1))
    } else if (e.deltaY < -12) {
      setFocusIdx((i) => Math.max(0, i - 1))
    }
  }

  async function libRun(task: () => Promise<LibState>) {
    setLibScan({ done: 0, total: 0 })
    try {
      const l = await task()
      setLibRoots(l.roots)
      setLibTracks(l.tracks)
    } catch {
      showToast('Library action failed')
    } finally {
      setLibScan(null)
    }
  }
  function libAddFolder() {
    const api = window.sonix
    if (api) libRun(() => api.pickLibraryFolder())
  }
  function libRescan() {
    const api = window.sonix
    if (api) libRun(() => api.scanLibrary())
  }
  function libRemoveFolder(p: string) {
    const api = window.sonix
    if (api) libRun(() => api.removeLibraryFolder(p))
  }
  function libPlay(list: LibTrack[], index: number, shuffled = false) {
    if (!list.length) return
    let queue: Track[]
    let startIdx = 0
    if (shuffled) {
      const arr = list.slice()
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[arr[i], arr[j]] = [arr[j], arr[i]]
      }
      queue = arr.slice(0, 200).map(libToTrack)
    } else {
      const start = Math.max(0, index - 20)
      queue = list.slice(start, start + 200).map(libToTrack)
      startIdx = index - start
    }
    setSidebarTab('queue')
    setResults(queue)
    setFocusIdx(startIdx)
    setLibOpen(false)
    playTrack(queue[startIdx], startIdx)
  }
  libPlayRef.current = libPlay

  async function exportLyricCard() {
    const t = playingTrack ?? displayTrack
    const text = activeLine >= 0 ? lines[activeLine]?.text : ''
    if (!t || !text) {
      showToast('Play a song with synced lyrics first, then try again')
      return
    }
    const stage = document.querySelector('.stage')
    const accent = (stage ? getComputedStyle(stage).getPropertyValue('--accent') : '').trim() || '#ff8c28'
    showToast('Creating lyric card…')
    try {
      const blob = await renderLyricCard({
        text,
        title: t.title,
        artist: t.artist,
        accent,
        covers: [getArtworkUrl(t), t.art],
      })
      const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '-')
      const name = `${t.artist} - ${t.title} ${stamp}.png`
      let saved = false
      if (window.sonix) {
        await window.sonix.saveLyricCard(new Uint8Array(await blob.arrayBuffer()), name)
        saved = true
      } else {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = name
        a.click()
      }
      let copied = false
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
        copied = true
      } catch {}
      showToast(
        `Lyric card ${saved ? 'saved to Pictures\\SoniX Lyric Cards' : 'downloaded'}${copied ? ' and copied' : ''}`
      )
    } catch {
      showToast('Could not create the lyric card')
    }
  }
  exportCardRef.current = exportLyricCard
  mediaCmdRef.current = (c) => {
    if (c === 'toggle') togglePlay()
    else if (c === 'next') playNext()
    else if (c === 'prev') playPrev()
    else if (c === 'volup') changeVolume(volume + 0.05)
    else if (c === 'voldown') changeVolume(volume - 0.05)
  }
  trayCmdRef.current = (command) => {
    if (command.action === 'toggle') togglePlay()
    else if (command.action === 'next') void playNext()
    else if (command.action === 'prev') playPrev()
    else if (command.action === 'shuffle') setShuffle((current: boolean) => !current)
    else if (command.action === 'repeat') cycleRepeatMode()
    else if (command.action === 'mute') toggleMute()
    else if (command.action === 'seek') seekTo(totalDur > 0 ? command.value / totalDur : 0)
    else if (command.action === 'volume') changeVolume(command.value)
  }

  const lt = time + offset
  seekLineRef.current = (t: number) => {
    const a = audioRef.current
    if (!a) return
    a.currentTime = Math.max(0, t - offset)
    setTime(a.currentTime)
  }
  let activeLine = -1
  for (let i = 0; i < lines.length; i++) if (lines[i].t <= lt) activeLine = i
  const nextLineTime = activeLine >= 0 && lines[activeLine + 1] ? lines[activeLine + 1].t : lt + 4
  const prevLineText = activeLine > 0 && lines[activeLine - 1] ? lines[activeLine - 1].text : undefined

  const dateStr = nowDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '')
  const wallClockStr = nowDate
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
    .replace(/\s?[AP]M/i, '')
  const rawClock = showWallClock || !started ? wallClockStr : fmt(time)
  const [clockLeft, clockRight] = rawClock.split(':')

  const volAngleDeg = 142 + effectiveVol * 76
  const volAngleRad = (volAngleDeg * Math.PI) / 180
  const volKnobX = 180 + 162 * Math.cos(volAngleRad)
  const volKnobY = 180 + 162 * Math.sin(volAngleRad)

  const style = {
    '--accent': activeAccent,
    '--text': activeText,
    '--accent-fg': activeFg,
    '--glow-k': glowK.toFixed(2),
    ...(clockFont ? { '--clock-font': clockFont } : {}),
  } as React.CSSProperties

  xfadeRef.current = { sec: crossfade, start: startCrossfade }

  // ── OBS overlay: start/stop the local server and push the now-playing state ──
  const overlayUrl = overlayStatus?.url || 'http://127.0.0.1:45679/overlay'
  const buildOverlaySnapshot = (): OverlayState => {
    const t = playingTrack
    const a = audioRef.current
    return {
      title: t?.title || '',
      artist: t?.artist || '',
      album: t?.album || '',
      art: overlayArtUrl(t?.art || ''),
      lyric: activeLine >= 0 && lines[activeLine] ? lines[activeLine].text : '',
      playing,
      position: a ? a.currentTime : 0,
      duration: a && Number.isFinite(a.duration) && a.duration > 0 ? a.duration : totalDur,
      accent: activeAccent,
    }
  }

  useEffect(() => {
    const api = window.sonix
    if (!api?.configureOverlay) return
    let cancelled = false
    api
      .configureOverlay(overlayOn, buildOverlaySnapshot())
      .then((r) => {
        if (!cancelled) setOverlayStatus(r)
      })
      .catch((e) => {
        if (!cancelled) {
          setOverlayStatus({
            running: false,
            url: 'http://127.0.0.1:45679/overlay',
            error: (e && e.message) || 'Could not start the overlay server',
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [overlayOn])

  useEffect(() => {
    const api = window.sonix
    if (!api || !overlayOn || !overlayStatus?.running) return
    const push = () => api.updateOverlay(buildOverlaySnapshot())
    push()
    const id = window.setInterval(push, 450)
    return () => window.clearInterval(id)
  }, [overlayOn, overlayStatus?.running, playingTrack?.id, playing, activeLine, activeAccent, totalDur, lines])

  // ── Style editor actions ──
  function saveStylePreset() {
    const name = presetName.trim() || `Style ${stylePresets.length + 1}`
    const existing = stylePresets.find((p) => p.name.trim().toLowerCase() === name.toLowerCase())
    if (existing) {
      setStylePresets((prev) =>
        prev.map((p) =>
          p.id === existing.id ? { ...p, name, accent: styleAccent, glowK, clockFont } : p
        )
      )
      showToast(`Updated saved style "${name}"`)
    } else {
      const preset: StylePreset = {
        id: `st-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        accent: styleAccent,
        glowK,
        clockFont,
      }
      setStylePresets((prev) => [...prev, preset])
      showToast(`Saved style "${name}"`)
    }
    setPresetName('')
  }
  function applyStylePreset(p: StylePreset) {
    setStyleAccent(p.accent || '')
    setGlowK(Math.max(0, Math.min(2, p.glowK)))
    setClockFont(p.clockFont || '')
    showToast(`Applied style "${p.name}"`)
  }
  function deleteStylePreset(id: string) {
    const hit = stylePresets.find((p) => p.id === id)
    setStylePresets((prev) => prev.filter((p) => p.id !== id))
    if (hit) showToast(`Deleted saved style "${hit.name}"`)
  }
  function resetStyleEditor() {
    setStyleAccent('')
    setGlowK(1)
    setClockFont('')
    showToast('Style reset to theme defaults')
  }

  // ── System actions (startup, backup/restore, overlay) ──
  async function toggleLoginItem(next: boolean) {
    const api = window.sonix
    if (!api?.setLoginItem) return
    try {
      const r = await api.setLoginItem(next)
      setLoginSupported(!!r.supported)
      setLoginEnabled(!!r.enabled)
      if (r.ok) {
        showToast(
          r.enabled
            ? 'SoniX will now start with Windows, minimized to the tray'
            : 'SoniX will no longer start with Windows'
        )
      } else {
        showToast(r.error || 'Could not change the Windows startup setting')
      }
    } catch {
      showToast('Could not change the Windows startup setting')
    }
  }

  function collectBackupKeys(): Record<string, string> {
    const keys: Record<string, string> = {}
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith('ibaila-')) keys[k] = localStorage.getItem(k) ?? ''
    }
    return keys
  }

  function validateBackup(text: string): Record<string, string> | null {
    let obj: any
    try {
      obj = JSON.parse(text)
    } catch {
      return null
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null
    const raw = obj.keys
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    const jsonKeys = new Set([
      LS_PREFS,
      LS_LIKES,
      LS_LIKED_TRACKS,
      LS_RECENTS,
      LS_RESUME,
      LS_SYNC,
      LS_PLAYLISTS,
      LS_STYLE,
      LS_CUSTOM_LRC,
    ])
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(raw)) {
      if (!k.startsWith('ibaila-') || typeof v !== 'string') continue
      if (jsonKeys.has(k)) {
        try {
          JSON.parse(v)
        } catch {
          return null
        }
      }
      out[k] = v
    }
    return Object.keys(out).length ? out : null
  }

  function applyImportedBackup(text: string) {
    const keys = validateBackup(text)
    if (!keys) {
      showToast('That file is not a valid SoniX backup — nothing was changed')
      return
    }
    const existing: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith('ibaila-')) existing.push(k)
    }
    existing.forEach((k) => localStorage.removeItem(k))
    Object.entries(keys).forEach(([k, v]) => localStorage.setItem(k, v))
    showToast(`Backup restored (${Object.keys(keys).length} saved sections) — reloading…`)
    window.setTimeout(() => window.location.reload(), 700)
  }

  async function exportBackup() {
    const payload = JSON.stringify(
      {
        app: 'SoniX',
        version: APP_VERSION,
        exportedAt: new Date().toISOString(),
        keys: collectBackupKeys(),
      },
      null,
      2
    )
    const stamp = new Date().toISOString().slice(0, 10)
    const name = `SoniX-backup-${stamp}.json`
    const api = window.sonix
    if (api?.exportBackup) {
      try {
        const r = await api.exportBackup(payload, name)
        if (r.canceled) return
        if (r.ok) showToast(`Backup saved: ${r.filePath || name}`)
        else showToast(`Backup failed: ${r.error || 'unknown error'}`)
      } catch {
        showToast('Backup failed')
      }
      return
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([payload], { type: 'application/json' }))
    a.download = name
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    showToast(`Backup downloaded: ${name}`)
  }

  async function importBackup() {
    const api = window.sonix
    if (api?.importBackup) {
      try {
        const r = await api.importBackup()
        if (r.canceled) return
        if (!r.ok || typeof r.content !== 'string') {
          showToast(`Import failed: ${r.error || 'could not read that file'}`)
          return
        }
        applyImportedBackup(r.content)
      } catch {
        showToast('Import failed')
      }
      return
    }
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    input.onchange = () => {
      const f = input.files?.[0]
      if (f) f.text().then((t) => applyImportedBackup(t))
    }
    input.click()
  }

  function wipeAllData() {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith('ibaila-')) keys.push(k)
    }
    keys.forEach((k) => localStorage.removeItem(k))
    showToast('All SoniX data erased — reloading…')
    window.setTimeout(() => window.location.reload(), 700)
  }

  async function copyOverlayUrl() {
    try {
      await navigator.clipboard.writeText(overlayUrl)
      showToast('Overlay URL copied to clipboard')
    } catch {
      showToast('Could not copy — select the URL and copy it manually')
    }
  }

  const renderSharedLyricsStage = () => (
    <div className={'lyrics-stage' + sbClass}>
      <AnimatePresence>
        {!hideStageCard && (
          <motion.div
            className="stage-left-card"
            initial={{ opacity: 0, x: -30, scale: 0.92 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -40, scale: 0.88 }}
          >
            <div className="stage-card-box" onClick={togglePlay}>
              <img
                key={displayTrack?.id || 'stage-card-art'}
                src={getArtworkUrl(displayTrack)}
                alt=""
                onError={(e) => handleImageFallback(e, displayTrack)}
              />
              <div className="card-overlay">
                <div className="co-eq">|||</div>
                <div className="co-title">{displayTrack?.title}</div>
                <div className="co-artist">{displayTrack?.artist}</div>
              </div>
            </div>
            <div className="lyric-card-btns">
              <button className="other-lyrics-btn" onClick={cycleOtherLyrics}>
                <Icon name="search" size={12} /> Other lyrics{' '}
                {lyricVersions.length > 1 ? `(${lyricVerIdx + 1}/${lyricVersions.length})` : ''}
              </button>
              <button
                className="other-lyrics-btn"
                onClick={() => lrcInputRef.current?.click()}
                title={
                  playingTrack
                    ? `Load a custom .lrc lyric file for "${playingTrack.title}"`
                    : 'Play or select a song first, then load its .lrc file'
                }
              >
                <Icon name="note" size={12} /> Custom .lrc
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="stage-right-lyrics">
        <button
          className="lyric-style-btn"
          onClick={() => setLyricFocus(!lyricFocus)}
          title={lyricFocus ? 'Switch to single-phrase lyrics' : 'Switch to scrolling focus lyrics'}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {lyricFocus ? (
              <>
                <line x1="4" y1="12" x2="20" y2="12" />
              </>
            ) : (
              <>
                <line x1="4" y1="6" x2="20" y2="6" />
                <line x1="4" y1="12" x2="20" y2="12" />
                <line x1="4" y1="18" x2="14" y2="18" />
              </>
            )}
          </svg>
        </button>
        <button
          className="lyric-style-btn lyric-card-btn"
          onClick={exportLyricCard}
          title="Save this lyric as an image (Ctrl+Shift+S)"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="2.5" />
            <circle cx="9" cy="10" r="1.6" />
            <path d="M21 16l-5-5-8 8" />
          </svg>
        </button>
        {lyricFocus && lines.length > 0 ? (
          <FocusLyrics lines={lines} active={activeLine} seekRef={seekLineRef} />
        ) : (
          <>
        <ChalkGlitchBackdrop activeLine={activeLine} prevText={prevLineText} />
        <AnimatePresence mode="wait">
          {activeLine >= 0 && lines[activeLine] ? (
            <StageLyricPhrase
              key={activeLine}
              line={lines[activeLine]}
              time={lt}
              nextTime={nextLineTime}
              themeId={themeId}
            />
          ) : (
            <motion.div
              key="wait"
              className="ib-lyric-wait glitch-text"
              data-text="WAITING FOR?"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
            >
              {loadingAudio
                ? 'LOADING STREAM…'
                : loadingLyrics
                ? 'WAITING FOR?…'
                : lines.length
                ? 'WAITING FOR?'
                : 'NO SYNCED LYRICS FOUND'}
            </motion.div>
          )}
        </AnimatePresence>
          </>
        )}
      </div>
    </div>
  )

  return (
    <div
      ref={stageRef}
      className={
        `stage theme-${themeId}` +
        (isDraggingOver ? ' drag-over' : '') +
        (clockFont ? ' clock-font-override' : '') +
        (idle ? ' idle' : '')
      }
      style={style}
      onWheel={handleStageWheel}
      onDragOver={(e) => {
        if (rowDragRef.current || isInternalRowDrag(e)) return
        if (!hasDraggedFiles(e)) return
        e.preventDefault()
        if (!isDraggingOver) setIsDraggingOver(true)
      }}
      onDragLeave={(e) => {
        if (rowDragRef.current) return
        const next = e.relatedTarget as Node | null
        if (!next || !(e.currentTarget as HTMLElement).contains(next)) setIsDraggingOver(false)
      }}
      onDrop={(e) => {
        if (rowDragRef.current || isInternalRowDrag(e)) {
          e.preventDefault()
          setIsDraggingOver(false)
          endRowDrag()
          return
        }
        e.preventDefault()
        setIsDraggingOver(false)
        if (e.dataTransfer.files && e.dataTransfer.files.length) handleLocalFiles(e.dataTransfer.files)
      }}
    >
      {/* Hidden File Inputs: local MP3 / Cover Art / Video Loop, and custom .lrc lyrics */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/*,video/*,image/*,.lrc"
        style={{ display: 'none' }}
        onChange={(e) => {
          handleLocalFiles(e.target.files)
          e.target.value = ''
        }}
      />
      <input
        ref={lrcInputRef}
        type="file"
        accept=".lrc,text/plain"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) handleLrcFile(f)
          e.target.value = ''
        }}
      />

      {/* Sleek Frameless Drag Region & Window Controls Bar */}
      <div className="frameless-drag-bar">
        <div className="fd-brand">SoniX · v{APP_VERSION}</div>
        <div className="fd-win-btns">
          <button onClick={() => sendWindowCmd('mini')} title="Toggle Mini Always-on-Top PiP Mode">
            <Icon name="pin" size={13} />
          </button>
          <button onClick={() => setSettingsOpen(true)} title="Settings & Updates">
            <Icon name="gear" size={13} />
          </button>
          <button onClick={() => sendWindowCmd('min')} title="Minimize">
            <Icon name="min" size={13} />
          </button>
          <button onClick={() => sendWindowCmd('max')} title="Maximize / Restore">
            <Icon name="max" size={12} />
          </button>
          <button className="close" onClick={() => sendWindowCmd('close')} title="Close">
            <Icon name="x" size={14} />
          </button>
        </div>
      </div>

      {/* Toast Notification Banner */}
      <AnimatePresence>
        {toastMsg && (
          <motion.div
            className="studio-toast"
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
          >
            {toastMsg}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {whatsNewOpen && (
          <motion.div
            className="studio-modal-backdrop whats-new-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={dismissWhatsNew}
          >
            <motion.section
              className="studio-modal-card whats-new-card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="whats-new-title"
              initial={{ opacity: 0, y: 20, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.97 }}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="whats-new-heading">
                <span className="whats-new-logo"><Icon name="disc" size={20} /></span>
                <div className="whats-new-heading-copy">
                  <div className="whats-new-kicker">WELCOME TO SONIX · V{APP_VERSION}</div>
                  <h1 id="whats-new-title">More control over your listening.</h1>
                  <p>Here are the latest playback upgrades.</p>
                </div>
                <button className="top-pill icon-pill" onClick={dismissWhatsNew} title="Close welcome screen">
                  <Icon name="x" size={14} />
                </button>
              </div>

              <div className="whats-new-highlights">
                <div className="whats-new-item">
                  <span className="whats-new-item-icon"><Icon name="wave" size={17} /></span>
                  <span><strong>Gapless local playback</strong><small>Preloads the next local track to reduce pauses between songs.</small></span>
                </div>
                <div className="whats-new-item">
                  <span className="whats-new-item-icon"><Icon name="sliders" size={17} /></span>
                  <span><strong>Five-band equalizer</strong><small>Tune bass, mids and treble live in the Audio DSP Studio.</small></span>
                </div>
                <div className="whats-new-item">
                  <span className="whats-new-item-icon"><Icon name="globe" size={17} /></span>
                  <span><strong>Last.fm scrobbling</strong><small>Connect your account in System settings to share eligible listens.</small></span>
                </div>
              </div>

              <div className="whats-new-footer">
                <span>Enjoy the music.</span>
                <button className="top-pill active whats-new-start" onClick={dismissWhatsNew}>
                  Start listening <Icon name="chevron-right" size={14} />
                </button>
              </div>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {updatePromptOpen && !whatsNewOpen && latestRelease && (
          <motion.div
            className="studio-modal-backdrop whats-new-backdrop update-prompt-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setUpdatePromptOpen(false)}
          >
            <motion.section
              className="studio-modal-card whats-new-card update-prompt-card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="update-prompt-title"
              initial={{ opacity: 0, y: 20, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.97 }}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="whats-new-heading">
                <span className="whats-new-logo"><Icon name="sparkles" size={20} /></span>
                <div className="whats-new-heading-copy">
                  <div className="whats-new-kicker">SONIX UPDATE · {latestRelease.tag}</div>
                  <h1 id="update-prompt-title">A new version is ready.</h1>
                  <p>You’re running v{APP_VERSION}. Download the latest release from GitHub.</p>
                </div>
                <button
                  className="top-pill icon-pill"
                  onClick={() => setUpdatePromptOpen(false)}
                  title="Remind me later"
                >
                  <Icon name="x" size={14} />
                </button>
              </div>
              <pre className="release-notes">{latestRelease.notes}</pre>
              {updateDlPct !== null && (
                <div style={{ margin: '10px 0 6px' }}>
                  <div style={{ height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
                    <div
                      style={{
                        height: '100%',
                        width: `${updateDlPct}%`,
                        background: 'var(--accent, #ff7b24)',
                        transition: 'width 0.15s linear',
                      }}
                    />
                  </div>
                  <div style={{ fontSize: 11.5, opacity: 0.72, marginTop: 4 }}>
                    {updateDlPath ? 'Ready to install!' : `Downloading SoniX ${latestRelease.tag}… ${updateDlPct}%`}
                  </div>
                </div>
              )}
              <div className="whats-new-footer">
                {updateDlPct !== null && !updateDlPath ? (
                  <button
                    className="top-pill"
                    onClick={() => window.sonix?.cancelUpdate?.()}
                  >
                    Cancel download
                  </button>
                ) : (
                  <button className="top-pill" onClick={() => setUpdatePromptOpen(false)}>
                    Remind me later
                  </button>
                )}
                {updateDlPath ? (
                  <button
                    className="top-pill active whats-new-start"
                    onClick={() => void installDownloadedUpdate()}
                  >
                    <Icon name="check" size={13} /> Launch installer ({latestRelease.tag})
                  </button>
                ) : (
                  <button
                    className="top-pill active whats-new-start"
                    disabled={updateDlPct !== null}
                    onClick={() => void downloadUpdateInApp()}
                  >
                    <Icon name="download" size={13} />{' '}
                    {updateDlPct !== null ? `Downloading… ${updateDlPct}%` : 'Download update'}
                  </button>
                )}
              </div>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Fullscreen Background Video (Custom Local Loop or Official YT Music Video) or Album Cover */}
      {videoMode && (customVideoUrl || (displayTrack && !vidFailed)) ? (
        <video
          key={customVideoUrl || displayTrack?.id}
          className="bgvid"
          src={customVideoUrl || displayTrack?.vidSrc}
          autoPlay
          loop
          muted
          playsInline
          onError={() => setVidFailed(true)}
        />
      ) : (
        displayTrack?.art && <ArtBackground url={displayTrack.art} />
      )}

      <div className="shade" />
      <div className="vignette" />
      <div className="glow" />
      <div className="beat-flash" />

      {embersEnabled && (
        <div className="embers-layer">
          {EMBERS.map((em) => (
            <span
              key={em.id}
              className="ember-dot"
              style={{
                left: em.left,
                top: em.top,
                width: em.size,
                height: em.size,
                animationDuration: `${em.dur}s`,
                animationDelay: `${em.delay}s`,
              }}
            />
          ))}
        </div>
      )}

      <audio
        ref={(element) => {
          primaryAudioRef.current = element
          if (element && !audioRef.current) audioRef.current = element
        }}
        crossOrigin="anonymous"
        onPlay={(event) => {
          if (event.currentTarget !== audioRef.current) return
          setPlaying(true)
          setLoadingAudio(false)
        }}
        onPause={(event) => {
          if (event.currentTarget === audioRef.current) setPlaying(false)
        }}
        onTimeUpdate={(event) => {
          if (event.currentTarget === audioRef.current) enforceAbLoop()
        }}
        onEnded={(event) => {
          if (event.currentTarget !== audioRef.current) return
          advancePlaybackAfterEnded()
        }}
      />
      <audio
        ref={(element) => {
          secondaryAudioRef.current = element
        }}
        crossOrigin="anonymous"
        preload="none"
        aria-hidden="true"
        tabIndex={-1}
        style={{ display: 'none' }}
        onPlay={(event) => {
          if (event.currentTarget !== audioRef.current) return
          setPlaying(true)
          setLoadingAudio(false)
        }}
        onPause={(event) => {
          if (event.currentTarget === audioRef.current) setPlaying(false)
        }}
        onTimeUpdate={(event) => {
          if (event.currentTarget === audioRef.current) enforceAbLoop()
        }}
        onEnded={(event) => {
          if (event.currentTarget !== audioRef.current) return
          advancePlaybackAfterEnded()
        }}
      />

      {/* Top Bar with All 9 Themes + Instant YouTube Music Search Dropdown */}
      <div className="top-bar">
        <div className="search-wrap">
          <input
            className="search-input"
            placeholder="Search any song, phonk, artist, or lyrics (Press Enter)…"
            value={query}
            onFocus={() => setSearchFocused(true)}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && runSearch(query)}
            onBlur={() => setTimeout(() => setSearchFocused(false), 220)}
          />
          <button
            className={'hud-svg-btn search-go' + (searching ? ' is-loading' : '')}
            onClick={() => runSearch(query)}
            title={searching ? 'Searching…' : 'Search (Enter)'}
            disabled={searching}
          >
            {searching ? (
              <DotSpinner size={20} />
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
            )}
          </button>

          {searching && <span className="search-progress" aria-hidden="true" />}

          {searchFocused && !searchModalOpen && (
            <div className="sug-dropdown">
              {searching ? (
                <div className="search-loading">
                  <DotSpinner size={30} />
                  <div className="search-loading-text">
                    <b>Searching YouTube Music…</b>
                    <span>Looking for “{query.trim() || 'music'}”</span>
                  </div>
                </div>
              ) : suggestions.length > 0 ? (
                suggestions.map((s) => (
                  <div
                    key={s.id}
                    className="sug-item"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setQuery(`${s.artist} - ${s.title}`)
                      setResults((prev) => [s, ...prev.filter((x) => x.id !== s.id)])
                      setFocusIdx(0)
                      playTrack(s, 0)
                      setSearchFocused(false)
                    }}
                  >
                    <img
                      key={s.id}
                      src={getArtworkUrl(s)}
                      alt=""
                      onError={(e) => handleImageFallback(e, s)}
                    />
                    <div className="sug-meta">
                      <div className="sug-t">{s.title}</div>
                      <div className="sug-a">{s.artist}</div>
                    </div>
                    <span className="sug-play"><Icon name="play" size={11} /> Play</span>
                  </div>
                ))
              ) : recentSearches.length > 0 ? (
                <div className="recent-searches-box">
                  <div className="recent-head">
                    <span><Icon name="clock" size={12} /> RECENT SEARCHES</span>
                    <button
                      className="recent-clear-btn"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation()
                        setRecentSearches([])
                      }}
                    >
                      Clear
                    </button>
                  </div>
                  {recentSearches.map((term, i) => (
                    <div
                      key={i}
                      className="recent-search-item"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setQuery(term)
                        runSearch(term)
                      }}
                    >
                      <span><Icon name="search" size={12} /> {term}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          )}
        </div>

        <div className="top-actions">
          <div className="theme-picker" ref={themePickerRef}>
            <button
              type="button"
              className="theme-picker-trigger"
              onClick={() => setThemePickerOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={themePickerOpen}
              aria-controls="theme-picker-menu"
              title={`Change theme layout · ${THEMES[themeId].name}`}
            >
              <span
                key={themeSparkleKey}
                className={'theme-picker-sparkle' + (themeSparkleKey ? ' is-sparking' : '')}
              >
                <Icon name="sparkles" size={16} />
              </span>
              <span className="theme-picker-label">
                <small>APPEARANCE</small>
                <strong>{THEMES[themeId].name.replace(/^Theme \d+ · /, '')}</strong>
              </span>
              <Icon name={themePickerOpen ? 'chevron-up' : 'chevron-down'} size={13} />
            </button>
            <AnimatePresence>
              {themePickerOpen && (
                <motion.div
                  id="theme-picker-menu"
                  className="theme-picker-menu"
                  role="menu"
                  aria-label="Choose a theme"
                  initial={{ opacity: 0, y: -6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.98 }}
                  transition={{ duration: 0.16 }}
                >
                  <div className="theme-picker-heading">CHOOSE YOUR LOOK</div>
                  {(Object.keys(THEMES) as unknown as ThemeId[]).map((theme) => (
                    <button
                      type="button"
                      key={theme}
                      className={'theme-picker-option' + (theme === themeId ? ' active' : '')}
                      onClick={() => chooseTheme(theme)}
                      role="menuitemradio"
                      aria-checked={theme === themeId}
                    >
                      <span className="theme-picker-number">{String(theme).padStart(2, '0')}</span>
                      <span className="theme-picker-option-name">{THEMES[theme].name.replace(/^Theme \d+ · /, '')}</span>
                      <span className="theme-picker-swatch" style={{ backgroundColor: THEMES[theme].accent }} />
                      {theme === themeId && <Icon name="check" size={14} />}
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <button
            className={'hud-svg-btn top-btn' + (videoMode ? ' active' : '')}
            onClick={() => {
              setVidFailed(false)
              setVideoMode(!videoMode)
            }}
            title={videoMode ? 'Video background (click for cover art)' : 'Cover-art background (click for video)'}
          >
            {videoMode ? (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2.5" y="4" width="19" height="16" rx="2.5" /><line x1="7" y1="4" x2="7" y2="20" /><line x1="17" y1="4" x2="17" y2="20" /><line x1="2.5" y1="9" x2="7" y2="9" /><line x1="2.5" y1="15" x2="7" y2="15" /><line x1="17" y1="9" x2="21.5" y2="9" /><line x1="17" y1="15" x2="21.5" y2="15" /></svg>) : (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="M21 16l-5-5-8 8" /></svg>)}
          </button>
        </div>
      </div>

      {/* ================= DSP STUDIO MODAL (SLOWED + REVERB / PHONK BASS BOOST) ================= */}
      <AnimatePresence>
        {fxOpen && (
          <motion.div
            className="studio-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setFxOpen(false)}
          >
            <motion.div
              className="studio-modal-card"
              initial={{ scale: 0.92, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.92, y: 20 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="sm-header">
                <div>
                  <div className="sm-title title-with-icon"><Icon name="sliders" size={17} /> Real-Time Audio DSP Studio</div>
                  <div className="sm-sub">Live Web Audio 808 Sub-Bass, Slowed + Reverb & Speed Pitching</div>
                </div>
                <button className="top-pill icon-pill" onClick={() => setFxOpen(false)} title="Close"><Icon name="x" size={14} /></button>
              </div>

              <div className="dsp-presets-grid">
                {(
                  [
                    { id: 'normal', label: 'Normal Studio', icon: 'note' },
                    { id: 'phonk', label: 'Phonk 808 (+11dB)', icon: 'disc' },
                    { id: 'slowed', label: 'Slowed + Reverb (0.86x)', icon: 'wave' },
                    { id: 'nightcore', label: 'Nightcore (1.18x)', icon: 'zap' },
                    { id: 'vocal', label: 'Crisp Vocal Boost', icon: 'mic' },
                  ] as { id: DspPreset; label: string; icon: IconName }[]
                ).map((p) => (
                  <button
                    key={p.id}
                    className={'top-pill icon-pill' + (dspPreset === p.id ? ' active' : '')}
                    onClick={() => applyDspPreset(p.id)}
                  >
                    <Icon name={p.icon} size={13} /> {p.label}
                  </button>
                ))}
              </div>

              <div className="eq-panel">
                <div className="eq-panel-head">
                  <div>
                    <strong>Five-band equalizer</strong>
                    <span>Adjust playback from bass to air.</span>
                  </div>
                  <label className="dsp-check">
                    <input
                      type="checkbox"
                      checked={equalizerEnabled}
                      onChange={(event) => setEqualizerEnabled(event.target.checked)}
                    />
                    <span>On</span>
                  </label>
                  <button
                    className="top-pill"
                    onClick={() => setEqualizerGains(EQ_BANDS.map(() => 0))}
                    title="Reset all equalizer bands"
                  >
                    Reset
                  </button>
                </div>
                <div className="eq-bands">
                  {EQ_BANDS.map((band, index) => (
                    <label className="eq-band" key={band.frequency}>
                      <span>{band.label}</span>
                      <input
                        type="range"
                        min="-12"
                        max="12"
                        step="1"
                        value={equalizerGains[index] ?? 0}
                        aria-label={`${band.label} equalizer gain`}
                        onChange={(event) => {
                          const gain = Number(event.target.value)
                          setEqualizerGains((current) =>
                            current.map((value, i) => (i === index ? gain : value))
                          )
                        }}
                      />
                      <small>{(equalizerGains[index] ?? 0) > 0 ? '+' : ''}{equalizerGains[index] ?? 0} dB</small>
                    </label>
                  ))}
                </div>
              </div>

              <div className="dsp-sliders">
                <div className="dsp-row">
                  <span>Sub-Bass Boost (110Hz)</span>
                  <strong>{bassGain > 0 ? `+${bassGain}` : bassGain} dB</strong>
                  <LiquidMotion anchor="bottom" className="liquid-slider dsp-liquid-slider" squash={0.05} maxStretch={0.025} magnetDistance={1.5}>
                    <input
                      type="range"
                      min="-6"
                      max="15"
                      step="1"
                      value={bassGain}
                      onChange={(e) => setBassGain(Number(e.target.value))}
                    />
                  </LiquidMotion>
                </div>
                <div className="dsp-row">
                  <span>Treble Air / Presence</span>
                  <strong>{trebleGain > 0 ? `+${trebleGain}` : trebleGain} dB</strong>
                  <LiquidMotion anchor="bottom" className="liquid-slider dsp-liquid-slider" squash={0.05} maxStretch={0.025} magnetDistance={1.5}>
                    <input
                      type="range"
                      min="-6"
                      max="12"
                      step="1"
                      value={trebleGain}
                      onChange={(e) => setTrebleGain(Number(e.target.value))}
                    />
                  </LiquidMotion>
                </div>
                <div className="dsp-row">
                  <span>Tape Speed / Pitch</span>
                  <strong>{playbackSpeed.toFixed(2)}x</strong>
                  <LiquidMotion anchor="bottom" className="liquid-slider dsp-liquid-slider" squash={0.05} maxStretch={0.025} magnetDistance={1.5}>
                    <input
                      type="range"
                      min="0.70"
                      max="1.35"
                      step="0.02"
                      value={playbackSpeed}
                      onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                    />
                  </LiquidMotion>
                </div>
                <label className="dsp-check">
                  <input
                    type="checkbox"
                    checked={!preservePitch}
                    onChange={(e) => setPreservePitch(!e.target.checked)}
                  />
                  <span>Analog Vinyl Pitch Shift (Drop pitch when slowed down)</span>
                </label>

                {playingTrack && (
                  <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid rgba(255,255,255,0.1)' }}>
                    <div className="sm-sub" style={{ marginBottom: 8 }}>
                      Intro / Outro Trimmer — {playingTrack.title}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                      <button
                        className="top-pill"
                        onClick={() => {
                          const cur = trims[playingTrack.id] || { start: 0, end: null }
                          const next = { ...trims, [playingTrack.id]: { ...cur, start: Math.max(0, Math.round(time * 10) / 10) } }
                          setTrims(next)
                          saveTrims(next)
                          showToast(`Trim start set to ${fmtPad(time)}`)
                        }}
                      >
                        Set Start ({fmtPad(trims[playingTrack.id]?.start || 0)})
                      </button>
                      <button
                        className="top-pill"
                        onClick={() => {
                          const cur = trims[playingTrack.id] || { start: 0, end: null }
                          const next = { ...trims, [playingTrack.id]: { ...cur, end: Math.max(0, Math.round(time * 10) / 10) } }
                          setTrims(next)
                          saveTrims(next)
                          showToast(`Trim end set to ${fmtPad(time)}`)
                        }}
                      >
                        Set End ({trims[playingTrack.id]?.end ? fmtPad(trims[playingTrack.id].end!) : 'Full'})
                      </button>
                      {canDecodeWaveform(playingTrack.src) && (
                        <button
                          className="top-pill active"
                          onClick={async () => {
                            showToast('Analyzing silence…')
                            const b = await detectSilenceBounds(playingTrack.src)
                            if (!b) return showToast('No trimmable silence detected')
                            const next = { ...trims, [playingTrack.id]: b }
                            setTrims(next)
                            saveTrims(next)
                            showToast(`Auto-trimmed silence: ${fmtPad(b.start)} → ${fmtPad(b.end)}`)
                          }}
                        >
                          Auto-Trim Silence
                        </button>
                      )}
                      {trims[playingTrack.id] && (
                        <button
                          className="top-pill"
                          onClick={() => {
                            const next = { ...trims }
                            delete next[playingTrack.id]
                            setTrims(next)
                            saveTrims(next)
                            showToast('Trim cleared for this track')
                          }}
                        >
                          Clear Trim
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ================= SETTINGS & GITHUB AUTO-UPDATER MODAL ================= */}
      <AnimatePresence>
        {settingsOpen && (
          <motion.div
            className="studio-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setSettingsOpen(false)}
          >
            <motion.div
              className="studio-modal-card settings-card"
              initial={{ scale: 0.92, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.92, y: 20 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="sm-header settings-head">
                <div className="sm-head-left">
                  <span className="sm-badge">
                    <Icon name="gear" size={19} />
                  </span>
                  <div>
                    <div className="sm-title">SoniX Settings <span className="sm-title-accent">&amp; Updater</span></div>
                    <div className="sm-sub">Style, Audio Engine, Offline Library &amp; Software Updates</div>
                  </div>
                </div>
                <button className="top-pill icon-pill sm-close" onClick={() => setSettingsOpen(false)} title="Close (Esc)">
                  <Icon name="x" size={14} />
                </button>
              </div>

              <div className="settings-tabs">
                <button
                  className={'settings-tab' + (settingsTab === 'general' ? ' active' : '')}
                  onClick={() => setSettingsTab('general')}
                >
                  <Icon name="sparkles" size={13} /> General
                </button>
                <button
                  className={'settings-tab' + (settingsTab === 'style' ? ' active' : '')}
                  onClick={() => setSettingsTab('style')}
                >
                  <Icon name="palette" size={13} /> Style
                </button>
                <button
                  className={'settings-tab' + (settingsTab === 'system' ? ' active' : '')}
                  onClick={() => setSettingsTab('system')}
                >
                  <Icon name="sliders" size={13} /> System
                </button>
                <button
                  className={'settings-tab' + (settingsTab === 'storage' ? ' active' : '')}
                  onClick={() => setSettingsTab('storage')}
                >
                  <Icon name="folder" size={13} /> Storage
                </button>
                <button
                  className={'settings-tab' + (settingsTab === 'updates' ? ' active' : '')}
                  onClick={() => {
                    setSettingsTab('updates')
                    if (updateStatus === 'idle') checkForGitHubUpdates()
                  }}
                >
                  <Icon name="refresh" size={13} /> Updates
                </button>
              </div>

              {settingsTab === 'general' && (
                <div className="settings-body">
                  <div className="set-section-label"><span>Playback &amp; Atmosphere</span></div>
                  <label className="set-toggle-row">
                    <div>
                      <div className="st-name title-with-icon"><Icon name="radio" size={14} /> Endless YouTube Music Auto-Radio</div>
                      <div className="st-desc">Automatically queue matching songs when your current queue finishes</div>
                    </div>
                    <input type="checkbox" checked={autoRadio} onChange={(e) => setAutoRadio(e.target.checked)} />
                  </label>

                  <label className="set-toggle-row">
                    <div>
                      <div className="st-name title-with-icon"><Icon name="wave" size={14} /> Beat-Reactive Background</div>
                      <div className="st-desc">Gently pulse the background lights and cover glow to the kick drum and bass</div>
                    </div>
                    <input type="checkbox" checked={beatBg} onChange={(e) => setBeatBg(e.target.checked)} />
                  </label>

                  <label className="set-toggle-row">
                    <div>
                      <div className="st-name title-with-icon"><Icon name="heart" size={14} /> Beat-Reactive Outer Border Glow</div>
                      <div className="st-desc">Pulse the glowing screen border to the kick drum and bass</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={beatReactiveGlow}
                      onChange={(e) => setBeatReactiveGlow(e.target.checked)}
                    />
                  </label>

                  <label className="set-toggle-row">
                    <div>
                      <div className="st-name title-with-icon"><Icon name="disc" size={14} /> Album Art Beat Bounce</div>
                      <div className="st-desc">Tactile kick-drum scale bounce on cover art (100% beat-synced)</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={artBounceEnabled}
                      onChange={(e) => setArtBounceEnabled(e.target.checked)}
                    />
                  </label>

                  <label className="set-toggle-row">
                    <div>
                      <div className="st-name title-with-icon"><Icon name="sparkles" size={14} /> Beat-Reactive Liquid Glass</div>
                      <div className="st-desc">Add a subtle, clamped spring pulse to player controls (off by default)</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={liquidAudioReactive}
                      onChange={(e) => setLiquidAudioReactive(e.target.checked)}
                    />
                  </label>

                  <label className="set-toggle-row">
                    <div>
                      <div className="st-name title-with-icon"><Icon name="palette" size={14} /> Dynamic Cover Art Colors</div>
                      <div className="st-desc">Extract dominant color palette from the active song's cover</div>
                    </div>
                    <input type="checkbox" checked={autoColor} onChange={(e) => setAutoColor(e.target.checked)} />
                  </label>

                  <label className="set-toggle-row">
                    <div>
                      <div className="st-name title-with-icon"><Icon name="sparkles" size={14} /> Floating Border Ember Particles</div>
                      <div className="st-desc">Show twinkling firefly embers along the screen edges</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={embersEnabled}
                      onChange={(e) => setEmbersEnabled(e.target.checked)}
                    />
                  </label>

                  <label className="set-toggle-row">
                    <div>
                      <div className="st-name title-with-icon"><Icon name="mic" size={14} /> Scrolling Focus Lyrics</div>
                      <div className="st-desc">Show the whole song with the current line big and the rest faded (turn off for one phrase at a time)</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={lyricFocus}
                      onChange={(e) => setLyricFocus(e.target.checked)}
                    />
                  </label>

                  <label className="set-toggle-row">
                    <div>
                      <div className="st-name title-with-icon"><Icon name="eye" size={14} /> Auto-Hide Controls When Idle</div>
                      <div className="st-desc">After 15 seconds without moving the mouse, fade out the buttons and lists so only the art, clock and lyrics remain</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={idleHide}
                      onChange={(e) => setIdleHide(e.target.checked)}
                    />
                  </label>

                  <div className="set-section-label"><span>Audio Engine</span></div>
                  <label className="set-toggle-row">
                    <div>
                      <div className="st-name title-with-icon"><Icon name="sliders" size={14} /> Smart Volume Normalization</div>
                      <div className="st-desc">Gently levels loud YouTube tracks and quiet local files using a Web Audio compressor</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={normalizeOn}
                      onChange={(e) => setNormalizeOn(e.target.checked)}
                    />
                  </label>

                  <div className="set-toggle-row">
                    <div>
                      <div className="st-name title-with-icon"><Icon name="volume" size={14} /> Audio Output Device</div>
                      <div className="st-desc">Route SoniX audio to a specific speaker or headset independently of Windows default</div>
                    </div>
                    <select
                      className="set-input"
                      style={{ minWidth: 190, maxWidth: 260 }}
                      value={outputDeviceId}
                      onChange={(e) => setOutputDeviceId(e.target.value)}
                    >
                      <option value="">System Default</option>
                      {outputDevices
                        .filter((d) => d.deviceId !== 'default')
                        .map((d) => (
                          <option key={d.deviceId} value={d.deviceId}>
                            {d.label}
                          </option>
                        ))}
                    </select>
                  </div>

                  {window.sonix && (
                    <>
                      <div className="set-section-label"><span>Windows &amp; Discord</span></div>
                      <label className="set-toggle-row">
                        <div>
                          <div className="st-name title-with-icon"><Icon name="bell" size={14} /> Song-Change Notifications</div>
                          <div className="st-desc">Show a small pop-up with the new song when SoniX is minimized or in the tray</div>
                        </div>
                        <input type="checkbox" checked={notifyOn} onChange={(e) => setNotifyOn(e.target.checked)} />
                      </label>

                      <label className="set-toggle-row">
                        <div>
                          <div className="st-name title-with-icon"><Icon name="tray" size={14} /> Close Button Hides To Tray</div>
                          <div className="st-desc">Music keeps playing from the tray icon (installed app only; quit from the tray menu)</div>
                        </div>
                        <input type="checkbox" checked={closeToTray} onChange={(e) => setCloseToTray(e.target.checked)} />
                      </label>

                      <label className="set-toggle-row">
                        <div>
                          <div className="st-name title-with-icon"><Icon name="gamepad" size={14} /> Discord “Listening To” Status</div>
                          <div className="st-desc">Show the current song on your Discord profile (the Discord desktop app must be open)</div>
                        </div>
                        <input type="checkbox" checked={discordOn} onChange={(e) => setDiscordOn(e.target.checked)} />
                      </label>

                      <div className="set-toggle-row set-discord-id">
                        <div>
                          <div className="st-name">Discord Application ID</div>
                          <div className="st-desc">
                            Create a free app named SoniX at discord.com/developers/applications and paste its Application ID here
                          </div>
                        </div>
                        <input
                          className="set-input"
                          placeholder="e.g. 123456789012345678"
                          value={discordId}
                          onChange={(e) => setDiscordId(e.target.value.replace(/[^0-9]/g, ''))}
                        />
                      </div>
                    </>
                  )}

                  <div className="storage-box">
                    <div className="st-name title-with-icon"><Icon name="globe" size={14} /> Stage Background &amp; Shortcuts</div>
                    <div className="st-desc">
                      Use your own audio or video loop behind the player, or open the keyboard cheat sheet.
                    </div>
                    <div className="set-actions-row" style={{ marginTop: 10 }}>
                      <button className="top-pill active" onClick={() => fileInputRef.current?.click()}>
                        Load Custom Audio / Video Loop
                      </button>
                      {customVideoUrl && (
                        <button
                          className="top-pill"
                          onClick={() => {
                            setCustomVideoUrl(null)
                            showToast('Restored official YouTube Music video background.')
                          }}
                        >
                          Reset Custom Video Loop
                        </button>
                      )}
                      <button className="top-pill" onClick={() => setHelpOpen(true)}>
                        <Icon name="help" size={13} /> Keyboard Shortcuts
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {settingsTab === 'style' && (
                <div className="settings-body">
                  <div className="storage-box">
                    <div className="sec-head">
                      <div>
                        <div className="st-name title-with-icon"><Icon name="palette" size={14} /> Accent Color &amp; Moods</div>
                        <div className="st-desc">
                          Pick your own accent, let the time of day set the mood, or use each theme's own colors.
                        </div>
                      </div>
                      <span className="mood-chip" title="Current time-of-day mood">
                        <i style={{ background: currentMood.accent }} /> {currentMood.name}
                      </span>
                    </div>

                    <label className="set-toggle-row">
                      <div>
                        <div className="st-name">Time-of-Day Mood Colors</div>
                        <div className="st-desc">
                          Sky Blue in the morning, Mint at midday, Amber in the evening, Rose at night and Violet after
                          midnight. A manual accent below overrides this.
                        </div>
                      </div>
                      <input type="checkbox" checked={moodOn} onChange={(e) => setMoodOn(e.target.checked)} />
                    </label>

                    <div className="set-color-row">
                      <span className="set-label">Manual accent color</span>
                      <input
                        type="color"
                        className="set-color"
                        aria-label="Manual accent color"
                        value={normalizeHex(styleAccent || activeAccent, '#ff7b24')}
                        onChange={(e) => setStyleAccent(e.target.value)}
                      />
                      <input
                        className="set-input set-hex"
                        placeholder="Theme default"
                        value={styleAccent}
                        maxLength={7}
                        onChange={(e) => setStyleAccent(e.target.value.trim())}
                      />
                      {styleAccent && (
                        <button className="top-pill" onClick={() => setStyleAccent('')}>
                          Use theme default
                        </button>
                      )}
                    </div>
                    <div className="set-swatches">
                      {DEFAULT_ACCENT_SWATCHES.map((c) => (
                        <button
                          key={c}
                          className={'set-swatch' + (manualAccent === c ? ' active' : '')}
                          style={{ background: c }}
                          title={`Use ${c}`}
                          onClick={() => setStyleAccent(c)}
                        />
                      ))}
                    </div>
                    <div className="set-note">
                      {manualAccent
                        ? 'Manual accent is active. It overrides mood colors and cover-art colors.'
                        : moodOn
                        ? `Mood colors are active (${currentMood.name}). Cover-art colors are paused while moods are on.`
                        : autoColor
                        ? 'Cover-art colors are active. Turn on Time-of-Day Moods or pick a manual accent to override them.'
                        : 'Using your theme’s own colors.'}
                    </div>
                  </div>

                  <div className="storage-box">
                    <div className="st-name title-with-icon"><Icon name="sparkles" size={14} /> Glow &amp; Clock</div>
                    <div className="set-slider-row">
                      <span className="set-label">Glow strength</span>
                      <input
                        type="range"
                        min={0}
                        max={2}
                        step={0.05}
                        value={glowK}
                        onChange={(e) => setGlowK(Number(e.target.value))}
                      />
                      <span className="set-value">{Math.round(glowK * 100)}%</span>
                    </div>
                    <div className="set-slider-row">
                      <span className="set-label">Clock font</span>
                      <select
                        className="set-select"
                        value={clockFont}
                        onChange={(e) => setClockFont(e.target.value)}
                      >
                        {CLOCK_FONTS.map((f) => (
                          <option key={f.value} value={f.value}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="set-note">Glow 100% is the original look. 0% turns the halo off; 200% makes it dramatic.</div>
                  </div>

                  <div className="storage-box">
                    <div className="st-name title-with-icon"><Icon name="save" size={14} /> Saved Style Presets</div>
                    <div className="st-desc">
                      Save the accent, glow and clock font above as a named preset you can switch back to any time.
                    </div>
                    <div className="fsm-row" style={{ marginTop: 8 }}>
                      <input
                        className="search-input"
                        placeholder="Preset name (e.g. Warm Night)"
                        value={presetName}
                        maxLength={40}
                        onChange={(e) => setPresetName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveStylePreset()
                        }}
                      />
                      <button className="top-pill active" onClick={saveStylePreset}>
                        <Icon name="save" size={13} /> Save Preset
                      </button>
                      <button className="top-pill" onClick={resetStyleEditor}>
                        Reset
                      </button>
                    </div>
                    {stylePresets.length === 0 ? (
                      <div className="set-note">No saved presets yet.</div>
                    ) : (
                      <div className="preset-list">
                        {stylePresets.map((p) => (
                          <div className="preset-row" key={p.id}>
                            <span
                              className="preset-dot"
                              style={{ background: p.accent || 'linear-gradient(135deg, #888, #444)' }}
                            />
                            <div className="preset-meta">
                              <div className="preset-name">{p.name}</div>
                              <div className="preset-sub">
                                {p.accent ? p.accent : 'Theme accent'} · Glow {Math.round(p.glowK * 100)}% ·{' '}
                                {p.clockFont
                                  ? CLOCK_FONTS.find((f) => f.value === p.clockFont)?.label || 'Custom font'
                                  : 'Theme clock font'}
                              </div>
                            </div>
                            <button className="top-pill active" onClick={() => applyStylePreset(p)}>
                              Apply
                            </button>
                            <button
                              className="top-pill danger"
                              title={`Delete preset "${p.name}"`}
                              onClick={() => deleteStylePreset(p.id)}
                            >
                              <Icon name="trash" size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {settingsTab === 'system' && (
                <div className="settings-body">
                  <div className="set-section-label"><span>Windows &amp; Hotkeys</span></div>
                  <label className="set-toggle-row">
                    <div>
                      <div className="st-name title-with-icon"><Icon name="monitor" size={14} /> Start with Windows</div>
                      <div className="st-desc">
                        {loginSupported
                          ? 'Launch SoniX quietly in the system tray when you sign in to Windows.'
                          : 'Start with Windows is available in the installed app only (not in the development preview).'}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={loginEnabled}
                      disabled={!loginSupported}
                      onChange={(e) => toggleLoginItem(e.target.checked)}
                    />
                  </label>

                  <label className="set-toggle-row">
                    <div>
                      <div className="st-name title-with-icon"><Icon name="zap" size={14} /> Global Media Hotkeys</div>
                      <div className="st-desc">
                        Work anywhere in Windows, even when SoniX is in the background: Ctrl+Alt+Space (play/pause),
                        Ctrl+Alt+Right (next), Ctrl+Alt+Left (previous), Ctrl+Alt+Up / Down (volume).
                      </div>
                      {hotkeysOn && hotkeyReport && hotkeyReport.failed.length > 0 && (
                        <div className="set-warn">
                          Already used by another app: {hotkeyReport.failed.join(', ')}
                        </div>
                      )}
                    </div>
                    <input type="checkbox" checked={hotkeysOn} onChange={(e) => setHotkeysOn(e.target.checked)} />
                  </label>

                  <div className="set-section-label"><span>Overlay &amp; Playback</span></div>
                  <div className="storage-box">
                    <div className="sec-head">
                      <div>
                        <div className="st-name title-with-icon"><Icon name="layers" size={14} /> OBS Overlay (Now Playing)</div>
                        <div className="st-desc">
                          Show the current cover, title, artist, lyric line and progress bar as a transparent browser
                          source in OBS, Streamlabs or XSplit.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={overlayOn}
                        onChange={(e) => setOverlayOn(e.target.checked)}
                      />
                    </div>
                    {overlayOn && (
                      <>
                        {overlayStatus?.running ? (
                          <>
                            <div className="set-url-row">
                              <code className="set-url">{overlayUrl}</code>
                              <button className="top-pill active" onClick={copyOverlayUrl}>
                                <Icon name="copy" size={13} /> Copy URL
                              </button>
                            </div>
                            <div className="set-note">
                              In OBS: Sources → + → Browser → paste the URL → width 1920, height 1080. The page
                              background is transparent, so it sits cleanly over your camera or gameplay. Local only:
                              it listens on 127.0.0.1 and never leaves your PC.
                            </div>
                          </>
                        ) : overlayStatus?.error ? (
                          <div className="set-warn">
                            {overlayStatus.error} Close the app using port 45679 and toggle this off and on again.
                          </div>
                        ) : (
                          <div className="set-note">Starting the local overlay server…</div>
                        )}
                      </>
                    )}
                  </div>

                  <div className="storage-box">
                    <div className="st-name title-with-icon"><Icon name="layers" size={14} /> Crossfade</div>
                    <div className="st-desc">
                      Blend the last seconds of a local-library song, preview or dropped file into the next song.
                      Streaming songs from YouTube cannot be crossfaded because only one stream is available at a time.
                    </div>
                    <label className="set-toggle-row">
                      <div>
                        <strong>Gapless local playback</strong>
                        <small>Preload the next local-library track to reduce pauses. Crossfade takes priority; decoder padding can still vary by file format.</small>
                      </div>
                      <input
                        type="checkbox"
                        checked={gaplessPlayback}
                        onChange={(event) => setGaplessPlayback(event.target.checked)}
                      />
                    </label>
                    <div className="set-slider-row">
                      <span className="set-label">Crossfade length</span>
                      <select
                        className="set-select"
                        value={crossfade}
                        onChange={(e) => setCrossfade(Number(e.target.value))}
                      >
                        <option value={0}>Off</option>
                        <option value={3}>3 seconds</option>
                        <option value={5}>5 seconds</option>
                        <option value={8}>8 seconds</option>
                        <option value={12}>12 seconds</option>
                      </select>
                    </div>
                  </div>

                  <div className="set-section-label"><span>Listening services</span></div>
                  <div className="storage-box">
                    <div className="st-name title-with-icon"><Icon name="wave" size={14} /> Last.fm scrobbling</div>
                    <div className="st-desc">
                      Send a track to Last.fm after you have listened to at least half of it or four minutes, whichever comes first.
                      Tracks shorter than 30 seconds are not scrobbled. Your API credentials are encrypted in this Windows user account.
                    </div>

                    {(!lastFmStatus.configured || lastFmEditCredentials) && (
                      <div className="lastfm-credentials">
                        <div className="set-note">
                          Create a Last.fm API application at last.fm/api/account/create, then enter its API key and shared secret.
                        </div>
                        <label className="lastfm-field">
                          <span>API key</span>
                          <input
                            className="search-input"
                            value={lastFmApiKey}
                            onChange={(event) => setLastFmApiKey(event.target.value)}
                            autoComplete="off"
                            spellCheck={false}
                          />
                        </label>
                        <label className="lastfm-field">
                          <span>Shared secret</span>
                          <input
                            className="search-input"
                            type="password"
                            value={lastFmApiSecret}
                            onChange={(event) => setLastFmApiSecret(event.target.value)}
                            autoComplete="new-password"
                          />
                        </label>
                        <button
                          className="top-pill active"
                          onClick={saveLastFmSetup}
                          disabled={lastFmBusy || !lastFmApiKey.trim() || !lastFmApiSecret.trim()}
                        >
                          <Icon name="save" size={13} /> Save credentials securely
                        </button>
                      </div>
                    )}

                    {lastFmStatus.configured && !lastFmEditCredentials && (
                      <button
                        className="top-pill"
                        style={{ marginTop: 10 }}
                        onClick={() => setLastFmEditCredentials(true)}
                        disabled={lastFmBusy}
                      >
                        Change API credentials
                      </button>
                    )}

                    {lastFmStatus.configured && !lastFmStatus.connected && (
                      <div className="set-actions-row" style={{ marginTop: 10 }}>
                        {!lastFmAuthorizationPending ? (
                          <button
                            className="top-pill active"
                            onClick={beginLastFmAuthorization}
                            disabled={lastFmBusy}
                          >
                            <Icon name="globe" size={13} /> Connect Last.fm
                          </button>
                        ) : (
                          <button
                            className="top-pill active"
                            onClick={completeLastFmAuthorization}
                            disabled={lastFmBusy}
                          >
                            <Icon name="check" size={13} /> I authorized SoniX
                          </button>
                        )}
                      </div>
                    )}

                    {lastFmStatus.connected && (
                      <div className="lastfm-connected">
                        <div className="set-note">Connected as <strong>{lastFmStatus.username}</strong></div>
                        <label className="set-toggle-row">
                          <div>
                            <strong>Enable scrobbling</strong>
                            <small>Only listening activity is sent to Last.fm.</small>
                          </div>
                          <input
                            type="checkbox"
                            checked={lastFmEnabled}
                            onChange={(event) => setLastFmEnabled(event.target.checked)}
                          />
                        </label>
                        <button
                          className="top-pill"
                          onClick={disconnectLastFmAccount}
                          disabled={lastFmBusy}
                        >
                          Disconnect account
                        </button>
                      </div>
                    )}

                    {!!lastFmError && <div className="set-warn">{lastFmError}</div>}
                  </div>

                  <div className="set-section-label"><span>Data &amp; Backup</span></div>
                  <div className="storage-box">
                    <div className="st-name title-with-icon"><Icon name="save" size={14} /> Backup &amp; Restore</div>
                    <div className="st-desc">
                      Export your playlists, likes, settings, saved styles and custom lyrics into one small JSON file.
                      Restore it later or move it to another PC. Nothing is uploaded anywhere.
                    </div>
                    <div className="set-actions-row" style={{ marginTop: 8 }}>
                      <button className="top-pill active" onClick={exportBackup}>
                        <Icon name="upload" size={13} /> Export Backup
                      </button>
                      <button className="top-pill" onClick={importBackup}>
                        <Icon name="download" size={13} /> Restore from Backup
                      </button>
                    </div>
                  </div>

                  <div className="storage-box">
                    <div className="st-name title-with-icon"><Icon name="radio" size={14} /> Listen Together (Party Room)</div>
                    <div className="st-desc">
                      Host a local Wi-Fi / LAN room so friends can sync playback with you in real time (port 45680).
                    </div>
                    <div className="set-actions-row" style={{ marginTop: 10 }}>
                      {partyStatus.hosting ? (
                        <>
                          <code className="storage-path" style={{ margin: 0, flex: 1 }}>
                            {partyStatus.url} · Code: {partyStatus.roomCode} · {partyStatus.listeners || 0} listening
                          </code>
                          <button
                            className="top-pill"
                            onClick={async () => {
                              const st = await window.sonix?.stopParty?.()
                              if (st) setPartyStatus(st)
                              showToast('Party Room stopped')
                            }}
                          >
                            Stop Room
                          </button>
                        </>
                      ) : (
                        <button
                          className="top-pill active"
                          onClick={async () => {
                            const res = await window.sonix?.hostParty?.()
                            if (res?.ok) {
                              setPartyStatus(res)
                              showToast(`Hosting room ${res.roomCode}!`)
                            } else {
                              showToast(res?.error || 'Could not start Party Room')
                            }
                          }}
                        >
                          <Icon name="radio" size={13} /> Host Party Room
                        </button>
                      )}
                    </div>
                    <div className="fsm-row" style={{ marginTop: 10 }}>
                      <input
                        className="search-input"
                        placeholder="Host URL (e.g. http://192.168.1.5:45680)"
                        value={partyJoinUrl}
                        onChange={(e) => setPartyJoinUrl(e.target.value)}
                      />
                      <input
                        className="search-input"
                        style={{ maxWidth: 110 }}
                        placeholder="Code"
                        value={partyJoinCode}
                        onChange={(e) => setPartyJoinCode(e.target.value.toUpperCase())}
                      />
                      {partyJoined ? (
                        <button className="top-pill" onClick={leavePartyRoom}>Leave</button>
                      ) : (
                        <button className="top-pill active" onClick={joinPartyRoom}>Join</button>
                      )}
                    </div>
                  </div>

                  <div className="storage-box">
                    <div className="st-name title-with-icon"><Icon name="sparkles" size={14} /> SoniX Wrapped</div>
                    <div className="st-desc">
                      View your listening minutes, daily streak, top artists/albums, and 24-hour heatmap, or save a shareable recap card.
                    </div>
                    <div className="set-actions-row" style={{ marginTop: 10 }}>
                      <button className="top-pill active" onClick={() => { setSettingsOpen(false); setWrappedOpen(true) }}>
                        Open SoniX Wrapped
                      </button>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, opacity: 0.85 }}>
                        <input
                          type="checkbox"
                          checked={wrappedAutoShow}
                          onChange={(e) => setWrappedAutoShow(e.target.checked)}
                        />
                        Auto-show on startup
                      </label>
                    </div>
                  </div>

                  <div className="storage-box set-danger-box">
                    <div className="st-name title-with-icon"><Icon name="trash" size={14} /> Reset Everything</div>
                    <div className="st-desc">
                      Erase all SoniX data saved in this app (likes, playlists, settings, styles, custom lyrics and
                      library folders). Your music files on disk are never touched.
                    </div>
                    <div className="set-actions-row" style={{ marginTop: 8 }}>
                      {pendingWipe ? (
                        <>
                          <button className="top-pill danger-solid" onClick={wipeAllData}>
                            Yes, erase all SoniX data
                          </button>
                          <button className="top-pill" onClick={() => setPendingWipe(false)}>
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button className="top-pill danger" onClick={() => setPendingWipe(true)}>
                          <Icon name="trash" size={13} /> Erase All Data…
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {settingsTab === 'storage' && (
                <div className="settings-body">
                  <div className="storage-box">
                    <div className="st-name title-with-icon"><Icon name="folder" size={14} /> Offline Audio Library Location</div>
                    <div className="st-desc">Downloaded songs and offline audio files are saved in this folder on your PC.</div>
                    <code className="storage-path">{downloadsFolder}</code>
                    <div className="set-actions-row" style={{ marginTop: 10 }}>
                      <button className="top-pill active" onClick={() => sendWindowCmd('open-downloads')}>
                        <Icon name="folder" size={13} /> Open Downloads Folder in Explorer
                      </button>
                      <select
                        className="set-input"
                        style={{ minWidth: 88 }}
                        value={dlFormat}
                        onChange={(e) => setDlFormat(e.target.value as 'm4a' | 'mp3' | 'opus')}
                      >
                        <option value="m4a">.m4a</option>
                        <option value="mp3">.mp3</option>
                        <option value="opus">.opus</option>
                      </select>
                      <button
                        className="top-pill"
                        onClick={() => {
                          if (!playingTrack) return showToast('Play a song first to download it')
                          queueDownload(playingTrack)
                        }}
                      >
                        <Icon name="download" size={13} /> Queue Current Song
                      </button>
                    </div>
                    {dlJobs.length > 0 && (
                      <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: 11, fontWeight: 700, opacity: 0.65 }}>DOWNLOAD QUEUE ({dlJobs.length})</span>
                          <button
                            className="top-pill"
                            style={{ fontSize: 11, padding: '3px 8px' }}
                            onClick={() => setDlJobs((cur) => cur.filter((j) => j.status === 'downloading'))}
                          >
                            Clear Finished
                          </button>
                        </div>
                        {dlJobs.map((j) => (
                          <div key={j.id} style={{ padding: '8px 10px', borderRadius: 10, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                              <span style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {j.title} <span style={{ opacity: 0.55 }}>(.{j.format})</span>
                              </span>
                              <span style={{ opacity: 0.75, marginLeft: 8 }}>
                                {j.status === 'downloading' ? `${j.progress}%` : j.status.toUpperCase()}
                              </span>
                            </div>
                            <div style={{ height: 4, borderRadius: 999, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                              <div
                                style={{
                                  height: '100%',
                                  width: `${j.progress}%`,
                                  background: j.status === 'error' ? '#f87171' : 'var(--accent, #ff7b24)',
                                  transition: 'width 0.2s linear',
                                }}
                              />
                            </div>
                            {j.status === 'downloading' && (
                              <button
                                className="top-pill"
                                style={{ fontSize: 10, padding: '2px 7px', marginTop: 5 }}
                                onClick={() => window.sonix?.cancelDownload?.(j.id)}
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="storage-box">
                    <div className="st-name title-with-icon"><Icon name="zap" size={14} /> Smart Cache Manager</div>
                    <div className="st-desc">
                      Monitor disk usage for cached artwork, HTTP responses, and in-memory YouTube stream URLs.
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, marginTop: 12 }}>
                      <div style={{ padding: '10px 12px', borderRadius: 10, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)' }}>
                        <div style={{ fontSize: 11, opacity: 0.65 }}>Downloads</div>
                        <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>
                          {cacheInfo ? fmtBytes(cacheInfo.downloadsBytes) : '—'}
                        </div>
                        <div style={{ fontSize: 11, opacity: 0.55 }}>
                          {cacheInfo ? `${cacheInfo.downloadsCount} file${cacheInfo.downloadsCount === 1 ? '' : 's'}` : ''}
                        </div>
                      </div>
                      <div style={{ padding: '10px 12px', borderRadius: 10, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)' }}>
                        <div style={{ fontSize: 11, opacity: 0.65 }}>Art &amp; App Cache</div>
                        <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>
                          {cacheInfo ? fmtBytes(cacheInfo.appCacheBytes) : '—'}
                        </div>
                        <div style={{ fontSize: 11, opacity: 0.55 }}>
                          {cacheCapMb > 0 ? `Cap: ${cacheCapMb} MB` : 'Unlimited'}
                        </div>
                      </div>
                      <div style={{ padding: '10px 12px', borderRadius: 10, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)' }}>
                        <div style={{ fontSize: 11, opacity: 0.65 }}>Stream URLs</div>
                        <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>
                          {cacheInfo ? cacheInfo.streamCount + cacheInfo.searchCount : '—'}
                        </div>
                        <div style={{ fontSize: 11, opacity: 0.55 }}>
                          {cacheInfo ? `${cacheInfo.streamCount} stream · ${cacheInfo.searchCount} search` : ''}
                        </div>
                      </div>
                    </div>

                    {cacheCapMb > 0 && cacheInfo && (
                      <div style={{ marginTop: 12 }}>
                        <div style={{ height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                          <div
                            style={{
                              height: '100%',
                              width: `${Math.min(100, (cacheInfo.appCacheBytes / (cacheCapMb * 1024 * 1024)) * 100).toFixed(1)}%`,
                              background: 'var(--accent, #ff7b24)',
                              borderRadius: 999,
                              transition: 'width 0.25s ease',
                            }}
                          />
                        </div>
                      </div>
                    )}

                    <div className="set-toggle-row" style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                      <div>
                        <div className="st-name">Auto-Cap Art &amp; App Cache</div>
                        <div className="st-desc">Automatically clears cached images when size exceeds this limit</div>
                      </div>
                      <select
                        className="set-input"
                        style={{ minWidth: 130 }}
                        value={cacheCapMb}
                        onChange={(e) => setCacheCapMb(Number(e.target.value))}
                      >
                        <option value={0}>Unlimited</option>
                        <option value={100}>100 MB</option>
                        <option value={250}>250 MB</option>
                        <option value={500}>500 MB</option>
                        <option value={1024}>1 GB</option>
                        <option value={2048}>2 GB</option>
                      </select>
                    </div>

                    <div className="set-actions-row" style={{ marginTop: 10 }}>
                      <button
                        className="top-pill"
                        onClick={async () => {
                          if (window.sonix?.clearCache) {
                            setCacheInfo(await window.sonix.clearCache('stream'))
                          } else {
                            sendWindowCmd('clear-cache')
                          }
                          showToast('Cleared stream and search cache!')
                        }}
                      >
                        <Icon name="trash" size={13} /> Clear Stream Cache
                      </button>
                      <button
                        className="top-pill"
                        onClick={async () => {
                          if (window.sonix?.clearCache) {
                            setCacheInfo(await window.sonix.clearCache('art'))
                            showToast('Cleared art & app cache!')
                          }
                        }}
                      >
                        <Icon name="refresh" size={13} /> Clear Art Cache
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {settingsTab === 'updates' && (
                <div className="settings-body">
                  <div className="storage-box">
                    <div className="st-name title-with-icon"><Icon name="disc" size={14} /> Installed Version: v{APP_VERSION}</div>
                    <div className="st-desc" style={{ marginBottom: 8 }}>
                      GitHub Repository for Releases (Format: <code>username/repo</code>):
                    </div>
                    <div className="fsm-row">
                      <input
                        className="search-input"
                        value={ghRepo}
                        onChange={(e) => setGhRepo(e.target.value)}
                        placeholder="e.g. JohnssNoww001/SoniX"
                      />
                      <button className="top-pill active" onClick={checkForGitHubUpdates}>
                        <Icon name="refresh" size={13} /> Check for Updates
                      </button>
                    </div>
                  </div>

                  <div className="storage-box update-status-box">
                    {updateStatus === 'checking' && (
                      <div className="title-with-icon"><Icon name="refresh" size={14} /> Checking GitHub Releases for {ghRepo}…</div>
                    )}
                    {updateStatus === 'latest' && (
                      <div className="update-ok title-with-icon">
                        <Icon name="check" size={15} /> You are running the latest version (v{APP_VERSION})!
                      </div>
                    )}
                    {updateStatus === 'available' && latestRelease && (
                      <div>
                        <div className="update-new title-with-icon">
                          <Icon name="sparkles" size={15} /> New Update Available: {latestRelease.tag}
                        </div>
                        <pre className="release-notes">{latestRelease.notes}</pre>
                        {updateDlPct !== null && (
                          <div style={{ marginBottom: 10 }}>
                            <div style={{ height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
                              <div
                                style={{
                                  height: '100%',
                                  width: `${updateDlPct}%`,
                                  background: 'var(--accent, #ff7b24)',
                                  transition: 'width 0.15s linear',
                                }}
                              />
                            </div>
                          </div>
                        )}
                        <div className="set-actions-row">
                          {latestRelease.exeUrl && window.sonix?.downloadUpdate ? (
                            updateDlPath ? (
                              <button
                                className="top-pill active"
                                onClick={() => void installDownloadedUpdate()}
                              >
                                <Icon name="check" size={13} /> Launch Installer ({latestRelease.tag})
                              </button>
                            ) : (
                              <>
                                <button
                                  className="top-pill active"
                                  disabled={updateDlPct !== null}
                                  onClick={() => void downloadUpdateInApp()}
                                >
                                  <Icon name="download" size={13} />{' '}
                                  {updateDlPct !== null ? `Downloading… ${updateDlPct}%` : 'Download & Install In-App'}
                                </button>
                                {updateDlPct !== null && (
                                  <button
                                    className="top-pill"
                                    onClick={() => window.sonix?.cancelUpdate?.()}
                                  >
                                    Cancel
                                  </button>
                                )}
                              </>
                            )
                          ) : (
                            <button
                              className="top-pill active"
                              onClick={() =>
                                sendWindowCmd('open-url', latestRelease.exeUrl || latestRelease.url)
                              }
                            >
                              <Icon name="download" size={13} /> Download Latest Release (.exe)
                            </button>
                          )}
                          <button
                            className="top-pill"
                            onClick={() => sendWindowCmd('open-url', latestRelease.url)}
                          >
                            <Icon name="globe" size={13} /> View on GitHub
                          </button>
                        </div>
                      </div>
                    )}
                    {updateStatus === 'error' && (
                      <div style={{ color: '#fca5a5' }}>
                        Could not reach GitHub repo <code>{ghRepo}</code>. Once you publish your repo on GitHub, updates will appear here automatically!
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="settings-foot">
                <span className="settings-foot-brand"><i /> SoniX v{APP_VERSION}</span>
                <span>Changes are saved automatically on this PC.</span>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Search Modal */}
      <AnimatePresence>
        {searchModalOpen && (
          <motion.div
            className="floating-search-modal"
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 15, scale: 0.95 }}
          >
            <div className="fsm-row">
              <input
                autoFocus
                className="fsm-input"
                placeholder="Type any phonk, underground track, artist, or lyrics & press Enter…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') runSearch(query)
                  if (e.key === 'Escape') setSearchModalOpen(false)
                }}
              />
              <button className="top-pill active" onClick={() => runSearch(query)} disabled={searching}>
                {searching ? (
                  <>
                    <DotSpinner size={14} /> Searching…
                  </>
                ) : (
                  'Search All'
                )}
              </button>
              <button className="top-pill" onClick={() => setSearchModalOpen(false)}><Icon name="x" size={14} /></button>
            </div>
            {searching ? (
              <div className="search-loading fsm-loading">
                <DotSpinner size={34} />
                <div className="search-loading-text">
                  <b>Searching YouTube Music…</b>
                  <span>Looking for “{query.trim() || 'music'}”</span>
                </div>
              </div>
            ) : suggestions.length > 0 ? (
              <div className="fsm-suggestions">
                {suggestions.map((s) => (
                  <div
                    key={s.id}
                    className="sug-item"
                    onClick={() => {
                      setSearchModalOpen(false)
                      setResults((prev) => [s, ...prev.filter((x) => x.id !== s.id)])
                      setFocusIdx(0)
                      playTrack(s, 0)
                    }}
                  >
                    <img
                      key={s.id}
                      src={getArtworkUrl(s)}
                      alt=""
                      onError={(e) => handleImageFallback(e, s)}
                    />
                    <div className="sug-meta">
                      <div className="sug-t">{s.title}</div>
                      <div className="sug-a">{s.artist}</div>
                    </div>
                    <span className="sug-play"><Icon name="play" size={11} /></span>
                  </div>
                ))}
              </div>
            ) : recentSearches.length > 0 ? (
              <div className="fsm-suggestions">
                <div className="recent-head" style={{ padding: '4px 6px 6px' }}>
                  <span><Icon name="clock" size={12} /> RECENT SEARCHES</span>
                  <button className="recent-clear-btn" onClick={() => setRecentSearches([])}>
                    Clear
                  </button>
                </div>
                {recentSearches.map((term, i) => (
                  <div
                    key={i}
                    className="recent-search-item"
                    onClick={() => {
                      setQuery(term)
                      runSearch(term)
                    }}
                  >
                    <span><Icon name="search" size={12} /> {term}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ================= LOCAL MUSIC LIBRARY ================= */}
      <AnimatePresence>
        {libOpen && (
          <motion.div
            className="lib-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLibOpen(false)}
          >
            <motion.div
              className="lib-card"
              initial={{ opacity: 0, y: 24, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.98 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="lib-head">
                <div>
                  <div className="lib-title">Music Library</div>
                  <div className="lib-sub">
                    {libTracks.length} songs · {playlists.length} playlist{playlists.length === 1 ? '' : 's'} ·{' '}
                    {likedTracks.length} liked
                  </div>
                </div>
                <button className="lib-x" onClick={() => setLibOpen(false)} title="Close (Esc)">
                  <Icon name="x" size={14} />
                </button>
              </div>

              <div className="lib-tabs">
                <button
                  className={'lib-tab' + (libTab === 'songs' ? ' active' : '')}
                  onClick={() => { setLibTab('songs'); setOpenGroupKey(null) }}
                >
                  <Icon name="library" size={13} /> Songs
                </button>
                <button
                  className={'lib-tab' + (libTab === 'artists' ? ' active' : '')}
                  onClick={() => { setLibTab('artists'); setOpenGroupKey(null) }}
                >
                  <Icon name="mic" size={13} /> Artists ({artistGroups.length})
                </button>
                <button
                  className={'lib-tab' + (libTab === 'albums' ? ' active' : '')}
                  onClick={() => { setLibTab('albums'); setOpenGroupKey(null) }}
                >
                  <Icon name="disc" size={13} /> Albums ({albumGroups.length})
                </button>
                <button
                  className={'lib-tab' + (libTab === 'playlists' ? ' active' : '')}
                  onClick={() => setLibTab('playlists')}
                >
                  <Icon name="list" size={13} /> Playlists ({playlists.length})
                </button>
                <button
                  className={'lib-tab' + (libTab === 'favorites' ? ' active' : '')}
                  onClick={() => setLibTab('favorites')}
                >
                  <Icon name="heart" size={13} filled /> Favorites ({likedTracks.length})
                </button>
                <button
                  className={'lib-tab' + (libTab === 'history' ? ' active' : '')}
                  onClick={() => setLibTab('history')}
                >
                  <Icon name="timer" size={13} /> History
                </button>
                <button
                  className={'lib-tab' + (libTab === 'cleanup' ? ' active' : '')}
                  onClick={() => {
                    setLibTab('cleanup')
                    window.sonix?.findMissingLibraryTracks?.().then(setMissingIds).catch(() => {})
                  }}
                >
                  <Icon name="trash" size={13} /> Cleanup{duplicateGroups.length + missingIds.length > 0 ? ` (${duplicateGroups.length + missingIds.length})` : ''}
                </button>
              </div>

              {libTab === 'songs' && (
                <>
                  <div className="lib-roots">
                    {libRoots.map((r) => (
                      <span className="lib-chip" key={r} title={r}>
                        {r.split(/[\\/]/).filter(Boolean).slice(-2).join(' / ') || r}
                        <button onClick={() => libRemoveFolder(r)} title="Remove this folder from the library">
                          ×
                        </button>
                      </span>
                    ))}
                    <button className="lib-btn" onClick={libAddFolder} disabled={!!libScan}>
                      + Add folder
                    </button>
                    <button className="lib-btn" onClick={libRescan} disabled={!libRoots.length || !!libScan}>
                      Rescan
                    </button>
                  </div>

                  {libScan && (
                    <div className="lib-scan">
                      Scanning your music…{libScan.total ? ` ${libScan.done} / ${libScan.total}` : ''}
                    </div>
                  )}

                  <div className="lib-tools">
                    <input
                      className="lib-search"
                      placeholder="Search your library…"
                      value={libQuery}
                      onChange={(e) => setLibQuery(e.target.value)}
                      autoFocus
                    />
                    <button className="lib-btn accent" onClick={() => libPlay(libFiltered, 0)} disabled={!libFiltered.length}>
                      Play all
                    </button>
                    <button className="lib-btn" onClick={() => libPlay(libFiltered, 0, true)} disabled={!libFiltered.length}>
                      Shuffle
                    </button>
                  </div>

                  <LibraryPanel
                    tracks={libFiltered}
                    onPlay={onLibPlay}
                    onMenu={onLibMenu}
                    empty={
                      libTracks.length
                        ? 'No songs match your search.'
                        : 'Click “+ Add folder” and pick the folder that holds your music (MP3, FLAC, M4A, WAV, OGG).'
                    }
                  />
                </>
              )}

              {(libTab === 'artists' || libTab === 'albums') &&
                (() => {
                  const groups: TrackGroup[] = libTab === 'artists' ? artistGroups : albumGroups
                  const active = openGroupKey ? groups.find((g) => g.key === openGroupKey) : null
                  if (active) {
                    return (
                      <div className="lib-pl-detail">
                        <div className="lib-pl-bar">
                          <button className="lib-btn lib-back-btn" onClick={() => setOpenGroupKey(null)}>
                            <Icon name="chevron-left" size={14} /> All {libTab}
                          </button>
                          <div className="lib-pl-title" title={active.name}>{active.name}</div>
                          <button className="lib-btn accent" onClick={() => libPlay(active.tracks, 0)}>
                            <Icon name="play" size={11} /> Play all
                          </button>
                          <button className="lib-btn" onClick={() => libPlay(active.tracks, 0, true)}>
                            Shuffle
                          </button>
                        </div>
                        <LibraryPanel
                          tracks={active.tracks}
                          onPlay={onLibPlay}
                          onMenu={onLibMenu}
                          empty="No songs in this group."
                        />
                      </div>
                    )
                  }
                  return groups.length === 0 ? (
                    <div className="lib-empty">Add a local music folder to browse by {libTab}.</div>
                  ) : (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
                        gap: 12,
                        padding: '12px 4px',
                        overflowY: 'auto',
                        flex: 1,
                      }}
                    >
                      {groups.map((g) => (
                        <button
                          key={g.key}
                          onClick={() => setOpenGroupKey(g.key)}
                          style={{
                            textAlign: 'left',
                            background: 'rgba(255,255,255,0.05)',
                            border: '1px solid rgba(255,255,255,0.09)',
                            borderRadius: 12,
                            padding: 10,
                            color: '#fff',
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8,
                          }}
                        >
                          <img
                            src={g.art || FALLBACK_ART}
                            alt=""
                            loading="lazy"
                            onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ART }}
                            style={{
                              width: '100%',
                              aspectRatio: '1 / 1',
                              objectFit: 'cover',
                              borderRadius: libTab === 'artists' ? '50%' : 8,
                              background: 'rgba(255,255,255,0.06)',
                            }}
                          />
                          <div>
                            <div style={{ fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {g.name}
                            </div>
                            <div style={{ fontSize: 11, opacity: 0.65, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {g.subtitle}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )
                })()}

              {libTab === 'cleanup' && (
                <div style={{ overflowY: 'auto', flex: 1, padding: '8px 2px', display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div style={{ padding: 12, borderRadius: 12, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 700 }}>Missing / Moved Files ({missingIds.length})</div>
                        <div style={{ fontSize: 12, opacity: 0.65 }}>Tracks in your library whose files no longer exist on disk.</div>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          className="lib-btn"
                          onClick={async () => {
                            const ids = (await window.sonix?.findMissingLibraryTracks?.()) || []
                            setMissingIds(ids)
                            showToast(ids.length ? `Found ${ids.length} missing file(s)` : 'No missing files found!')
                          }}
                        >
                          Scan
                        </button>
                        {missingIds.length > 0 && (
                          <button
                            className="lib-btn accent"
                            onClick={async () => {
                              const lib = await window.sonix?.removeLibraryTracks?.(missingIds)
                              if (lib) {
                                setLibTracks(lib.tracks)
                                setMissingIds([])
                                showToast(`Removed ${missingIds.length} missing track(s)`)
                              }
                            }}
                          >
                            Remove All
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div style={{ padding: 12, borderRadius: 12, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
                    <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>Duplicate Tracks ({duplicateGroups.length} group{duplicateGroups.length === 1 ? '' : 's'})</div>
                    <div style={{ fontSize: 12, opacity: 0.65, marginBottom: 10 }}>
                      Same title, artist, and duration (±4s). Removing here removes the entry from SoniX’s library index only (keeps your file on disk).
                    </div>
                    {duplicateGroups.length === 0 ? (
                      <div style={{ fontSize: 12, opacity: 0.6 }}>No duplicates detected in your local library.</div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        {duplicateGroups.map((grp, gi) => (
                          <div key={gi} style={{ padding: 10, borderRadius: 10, background: 'rgba(0,0,0,0.22)', border: '1px solid rgba(255,255,255,0.06)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                              <div style={{ fontSize: 13, fontWeight: 700 }}>
                                {grp[0].title} — <span style={{ opacity: 0.7 }}>{grp[0].artist}</span> ({grp.length} copies)
                              </div>
                              <button
                                className="lib-btn"
                                onClick={async () => {
                                  const dropIds = grp.slice(1).map((x) => x.id)
                                  const lib = await window.sonix?.removeLibraryTracks?.(dropIds)
                                  if (lib) {
                                    setLibTracks(lib.tracks)
                                    showToast(`Kept 1 copy, removed ${dropIds.length} duplicate entry(s)`)
                                  }
                                }}
                              >
                                Keep First
                              </button>
                            </div>
                            {grp.map((item) => (
                              <div key={item.id} style={{ fontSize: 11, opacity: 0.65, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                • {item.path} ({fmtPad(item.dur || 0)})
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {libTab === 'playlists' &&
                (() => {
                  const pl = openPlaylistId ? playlists.find((p) => p.id === openPlaylistId) : null
                  if (pl) {
                    return (
                      <div className="lib-pl-detail">
                        <div className="lib-pl-bar">
                          <button
                            className="lib-btn lib-back-btn"
                            onClick={() => {
                              setOpenPlaylistId(null)
                              setEditingPlaylistId(null)
                              setPendingDeleteId(null)
                            }}
                          >
                            <Icon name="chevron-left" size={14} /> All playlists
                          </button>
                          <div className="lib-pl-title" title={pl.name}>
                            {pl.name}
                          </div>
                          <button
                            className="lib-btn accent"
                            disabled={!pl.tracks.length}
                            onClick={() => playPlaylist(pl)}
                          >
                            <Icon name="play" size={11} /> Play all
                          </button>
                          <button
                            className="lib-btn"
                            disabled={!pl.tracks.length}
                            onClick={() => playPlaylist(pl, true)}
                          >
                            Shuffle
                          </button>
                          <button
                            className="lib-btn"
                            disabled={!pl.tracks.length}
                            title="Export playlist as .m3u8"
                            onClick={async () => {
                              const m3u = exportM3u(pl.name, pl.tracks, libTracks)
                              const r = await window.sonix?.savePlaylistFile?.(m3u, `${pl.name}.m3u8`)
                              if (r?.ok) showToast(`Exported "${pl.name}.m3u8"`)
                            }}
                          >
                            Export .m3u8
                          </button>
                        </div>
                        {pl.tracks.length === 0 ? (
                          <div className="lib-empty">
                            This playlist is empty. Open Songs or Favorites, press the “⋯” button on a song and choose
                            “Add to playlist”.
                          </div>
                        ) : (
                          <div className="lib-list">
                            {pl.tracks.map((t, i) => {
                              const playingThis = playingTrack?.id === t.id
                              return (
                                <div
                                  key={t.id}
                                  className={'lib-row pl-track' + (playingThis ? ' playing' : '')}
                                  onClick={() => playTrackList(pl.tracks, i)}
                                  onContextMenu={(e) => openRowMenu(e, t, 'playlist', pl.id)}
                                >
                                  <span className="pl-index">{playingThis ? <Icon name="play" size={11} /> : i + 1}</span>
                                  <img
                                    loading="lazy"
                                    src={getArtworkUrl(t)}
                                    alt=""
                                    onError={(e) => handleImageFallback(e, t)}
                                  />
                                  <div className="lib-meta">
                                    <div className="lib-rt">{t.title}</div>
                                    <div className="lib-ra">{t.artist}</div>
                                  </div>
                                  <button
                                    className="lib-row-btn"
                                    title="Move up in playlist"
                                    disabled={i === 0}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      reorderPlaylistTracks(pl.id, i, i - 1)
                                    }}
                                  >
                                    <Icon name="chevron-up" size={14} />
                                  </button>
                                  <button
                                    className="lib-row-btn"
                                    title="Move down in playlist"
                                    disabled={i === pl.tracks.length - 1}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      reorderPlaylistTracks(pl.id, i, i + 1)
                                    }}
                                  >
                                    <Icon name="chevron-down" size={14} />
                                  </button>
                                  <button
                                    className="lib-row-btn"
                                    title="Remove from this playlist"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      removeTrackFromPlaylist(pl.id, t.id)
                                      showToast(`Removed "${t.title}" from "${pl.name}"`)
                                    }}
                                  >
                                    <Icon name="x" size={13} />
                                  </button>
                                  <button
                                    className="lib-row-btn"
                                    title="Song options"
                                    onClick={(e) => openRowMenu(e, t, 'playlist', pl.id)}
                                  >
                                    <Icon name="more" size={15} />
                                  </button>
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )
                  }
                  return (
                    <div className="lib-pl-wrap">
                      <div className="lib-tools">
                        <input
                          className="lib-search"
                          placeholder="Name your new playlist…"
                          value={newPlaylistName}
                          onChange={(e) => setNewPlaylistName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') createPlaylistFromInput()
                          }}
                        />
                        <button className="lib-btn accent" onClick={createPlaylistFromInput}>
                          <Icon name="plus" size={13} /> New playlist
                        </button>
                        <button
                          className="lib-btn"
                          title="Import .m3u, .m3u8, or .pls playlist"
                          onClick={async () => {
                            const r = await window.sonix?.openPlaylistFile?.()
                            if (!r?.ok || !r.content) return
                            const entries = parsePlaylistText(r.content)
                            if (!entries.length) return showToast('No tracks found in playlist file')
                            const matched: Track[] = []
                            for (const e of entries) {
                              const hit = matchEntryToLocal(e, libTracks)
                              if (hit) matched.push(libToTrack(hit))
                            }
                            const baseName = (r.filePath || 'Imported Playlist').split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || 'Imported Playlist'
                            if (!matched.length) return showToast(`Parsed ${entries.length} tracks, none matched local library`)
                            const np: Playlist = { id: `pl-${Date.now()}`, name: baseName, tracks: matched }
                            setPlaylists((cur) => [np, ...cur])
                            showToast(`Imported "${baseName}" (${matched.length}/${entries.length} matched locally)`)
                          }}
                        >
                          Import .m3u
                        </button>
                      </div>
                      <div className="lib-tools" style={{ marginTop: 6 }}>
                        <input
                          className="lib-search"
                          placeholder="Paste a public YouTube playlist link (https://youtube.com/playlist?list=…)…"
                          value={ytPlUrl}
                          onChange={(e) => setYtPlUrl(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && ytPlUrl.trim()) void importYouTubePlaylist(ytPlUrl, true)
                          }}
                        />
                        <button
                          className="lib-btn accent"
                          disabled={ytPlLoading || !ytPlUrl.trim()}
                          onClick={() => void importYouTubePlaylist(ytPlUrl, true)}
                        >
                          {ytPlLoading ? 'Loading…' : 'Import YT Playlist'}
                        </button>
                      </div>
                      {smartPlaylists.length > 0 && (
                        <div style={{ marginBottom: 12 }}>
                          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 1, opacity: 0.55, textTransform: 'uppercase', margin: '4px 0 8px' }}>
                            Smart Playlists (Auto)
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 8 }}>
                            {smartPlaylists.map((sp) => (
                              <button
                                key={sp.id}
                                onClick={() => playTrackList(sp.tracks, 0)}
                                style={{
                                  textAlign: 'left',
                                  padding: '9px 12px',
                                  borderRadius: 10,
                                  background: 'rgba(255,255,255,0.05)',
                                  border: '1px solid rgba(255,255,255,0.09)',
                                  color: '#fff',
                                  cursor: 'pointer',
                                }}
                              >
                                <div style={{ fontSize: 12.5, fontWeight: 700 }}>{sp.name}</div>
                                <div style={{ fontSize: 11, opacity: 0.6 }}>{sp.tracks.length} tracks · {sp.desc}</div>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {playlists.length === 0 ? (
                        <div className="lib-empty">
                          No playlists yet. Type a name above and click “New playlist”, or press “⋯” on any song and
                          choose “Add to playlist”.
                        </div>
                      ) : (
                        <div className="lib-list">
                          {playlists.map((p, idx) => (
                            <div
                              key={p.id}
                              className="lib-row pl-row"
                              onClick={() => {
                                if (editingPlaylistId !== p.id) setOpenPlaylistId(p.id)
                              }}
                            >
                              <div className="pl-badge">
                                <Icon name="list" size={18} />
                              </div>
                              <div className="lib-meta">
                                {editingPlaylistId === p.id ? (
                                  <input
                                    autoFocus
                                    className="lib-inline-input"
                                    value={editingPlaylistName}
                                    onChange={(e) => setEditingPlaylistName(e.target.value)}
                                    onClick={(e) => e.stopPropagation()}
                                    onBlur={commitPlaylistRename}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') commitPlaylistRename()
                                      if (e.key === 'Escape') {
                                        e.stopPropagation()
                                        setEditingPlaylistId(null)
                                      }
                                    }}
                                  />
                                ) : (
                                  <div className="lib-rt">{p.name}</div>
                                )}
                                <div className="lib-ra">
                                  {p.tracks.length} track{p.tracks.length === 1 ? '' : 's'}
                                </div>
                              </div>
                              <button
                                className="lib-row-btn play"
                                title="Play playlist"
                                disabled={!p.tracks.length}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  playPlaylist(p)
                                }}
                              >
                                <Icon name="play" size={13} />
                              </button>
                              <button
                                className="lib-row-btn"
                                title="Move playlist up"
                                disabled={idx === 0}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  reorderPlaylists(idx, idx - 1)
                                }}
                              >
                                <Icon name="chevron-up" size={14} />
                              </button>
                              <button
                                className="lib-row-btn"
                                title="Move playlist down"
                                disabled={idx === playlists.length - 1}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  reorderPlaylists(idx, idx + 1)
                                }}
                              >
                                <Icon name="chevron-down" size={14} />
                              </button>
                              <button
                                className="lib-row-btn"
                                title="Rename playlist"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setPendingDeleteId(null)
                                  setEditingPlaylistId(p.id)
                                  setEditingPlaylistName(p.name)
                                }}
                              >
                                <Icon name="edit" size={13} />
                              </button>
                              {pendingDeleteId === p.id ? (
                                <>
                                  <button
                                    className="lib-btn danger"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      deletePlaylist(p.id)
                                    }}
                                  >
                                    Delete?
                                  </button>
                                  <button
                                    className="lib-btn"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setPendingDeleteId(null)
                                    }}
                                  >
                                    Keep
                                  </button>
                                </>
                              ) : (
                                <button
                                  className="lib-row-btn danger"
                                  title="Delete playlist"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setEditingPlaylistId(null)
                                    setPendingDeleteId(p.id)
                                  }}
                                >
                                  <Icon name="trash" size={13} />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })()}

              {libTab === 'favorites' &&
                (likedTracks.length === 0 ? (
                  <div className="lib-empty">
                    No favorites yet. Press the heart button on any song to save it here.
                  </div>
                ) : (
                  <div className="lib-fav-wrap">
                    <div className="lib-tools">
                      <div className="lib-fav-note">Your liked songs, newest first.</div>
                      <button className="lib-btn accent" onClick={() => playTrackList(likedTracks, 0)}>
                        <Icon name="play" size={11} /> Play all
                      </button>
                      <button className="lib-btn" onClick={() => playTrackList(likedTracks, 0, true)}>
                        Shuffle
                      </button>
                    </div>
                    <div className="lib-list">
                      {likedTracks.map((t, i) => (
                        <div
                          key={t.id}
                          className={'lib-row' + (playingTrack?.id === t.id ? ' playing' : '')}
                          onClick={() => playTrackList(likedTracks, i)}
                          onContextMenu={(e) => openRowMenu(e, t, 'favorites')}
                        >
                          <img
                            loading="lazy"
                            src={getArtworkUrl(t)}
                            alt=""
                            onError={(e) => handleImageFallback(e, t)}
                          />
                          <div className="lib-meta">
                            <div className="lib-rt">{t.title}</div>
                            <div className="lib-ra">{t.artist}</div>
                          </div>
                          <button
                            className="lib-row-btn liked"
                            title="Remove from favorites"
                            onClick={(e) => {
                              e.stopPropagation()
                              toggleLike(t)
                            }}
                          >
                            <Icon name="heart" size={15} filled />
                          </button>
                          <button
                            className="lib-row-btn"
                            title="Song options"
                            onClick={(e) => openRowMenu(e, t, 'favorites')}
                          >
                            <Icon name="more" size={15} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

              {libTab === 'history' &&
                (playStats.recent.length === 0 && Object.keys(playStats.plays).length === 0 ? (
                  <div className="lib-empty">Nothing here yet — songs you play will show up in this history.</div>
                ) : (
                  <>
                    <div className="lib-tools">
                      <div className="lib-fav-note">Recently played, newest first.</div>
                      <button
                        className="lib-btn accent"
                        onClick={() => playTrackList(playStats.recent, 0)}
                        disabled={!playStats.recent.length}
                      >
                        <Icon name="play" size={11} /> Play all
                      </button>
                      <button
                        className="lib-btn"
                        onClick={() => playTrackList(playStats.recent, 0, true)}
                        disabled={!playStats.recent.length}
                      >
                        Shuffle
                      </button>
                      <button className="lib-btn" onClick={clearPlayHistory} title="Clear play history and counts">
                        <Icon name="trash" size={11} /> Clear
                      </button>
                    </div>
                    <div className="lib-list">
                      {playStats.recent.map((t, i) => (
                        <div
                          key={t.id + ':' + i}
                          className={'lib-row' + (playingTrack?.id === t.id ? ' playing' : '')}
                          onClick={() => playTrackList(playStats.recent, i)}
                          onContextMenu={(e) => openRowMenu(e, t, 'library')}
                        >
                          <img loading="lazy" src={getArtworkUrl(t)} alt="" onError={(e) => handleImageFallback(e, t)} />
                          <div className="lib-meta">
                            <div className="lib-rt">{t.title}</div>
                            <div className="lib-ra">{t.artist}</div>
                          </div>
                          {(playStats.plays[t.id]?.n ?? 0) > 1 && (
                            <span className="lib-plays" title="Times played">
                              {playStats.plays[t.id].n}×
                            </span>
                          )}
                          <div className="lib-dur">{libFmt(t.dur)}</div>
                          <button className="lib-row-btn" title="Song options" onClick={(e) => openRowMenu(e, t, 'library')}>
                            <Icon name="more" size={15} />
                          </button>
                        </div>
                      ))}
                    </div>
                    {topTracks.length > 0 && (
                      <>
                        <div className="lib-hist-sub">Most played</div>
                        <div className="lib-list">
                          {topTracks.map(({ t, n }, i) => (
                            <div
                              key={t.id}
                              className={'lib-row' + (playingTrack?.id === t.id ? ' playing' : '')}
                              onClick={() => playTrackList(topTracks.map((x) => x.t), i)}
                              onContextMenu={(e) => openRowMenu(e, t, 'library')}
                            >
                              <img loading="lazy" src={getArtworkUrl(t)} alt="" onError={(e) => handleImageFallback(e, t)} />
                              <div className="lib-meta">
                                <div className="lib-rt">{t.title}</div>
                                <div className="lib-ra">{t.artist}</div>
                              </div>
                              <span className="lib-plays" title="Times played">
                                {n} play{n === 1 ? '' : 's'}
                              </span>
                              <div className="lib-dur">{libFmt(t.dur)}</div>
                              <button className="lib-row-btn" title="Song options" onClick={(e) => openRowMenu(e, t, 'library')}>
                                <Icon name="more" size={15} />
                              </button>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </>
                ))}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Ultra-Tall Condensed Clock / Timer Numeral */}
      <div
        className={
          `clock-wrap ${baseTheme.clockStyle}` +
          (themeId === 4 ? ' corner-clock' : themeId === 9 ? ' zen-clock' : sbClass)
        }
        onClick={() => setShowWallClock(!showWallClock)}
        title="Click to toggle between Wall Clock (2:41) and Song Timer (0:13)"
      >
        <div className="clock-date">{dateStr}</div>
        <div className="clock-num">
          <span>{clockLeft}</span>
          <span className="clock-colon">
            <i />
            <i />
          </span>
          <span>{clockRight}</span>
        </div>
      </div>

      {/* 3D Tilted Left Tracklist Sidebar */}
      {isSidebarShown && (
        <div className="tilted-sidebar">
          <div className="sidebar-panel">
            <div className="sb-header">
              <div className="sb-collage">
                {(activeSidebarList.length ? activeSidebarList : results).slice(0, 4).map((item, idx) => (
                  <img
                    key={item.id || idx}
                    src={getArtworkUrl(item)}
                    alt=""
                    onError={(e) => handleImageFallback(e, item)}
                  />
                ))}
              </div>
              <div
                className="sb-head-text"
                style={{ cursor: 'pointer' }}
                onClick={() => setSidebarTab((t) => (t === 'queue' ? 'likes' : 'queue'))}
                title="Click to switch between Queue and Liked Songs"
              >
                <div className="sb-title">
                  {sidebarTab === 'likes' ? `Liked Songs (${likedTracks.length})` : 'Continue Playing'}{' '}
                  <Icon name="chevron-down" size={13} />
                </div>
                <div className="sb-sub">
                  {sidebarTab === 'likes'
                    ? 'Click header to return to Queue'
                    : displayTrack
                    ? `Songs like ${displayTrack.title}`
                    : `Showing ${results.length} tracks`}
                </div>
              </div>
              <button
                className={'sb-refresh-btn' + (sidebarTab === 'likes' ? ' active-like-tab' : '')}
                onClick={() => setSidebarTab((t) => (t === 'queue' ? 'likes' : 'queue'))}
                title="Toggle Liked Songs Playlist"
              >
                <Icon name="heart" size={16} filled={sidebarTab === 'likes'} />
              </button>
            </div>

            <div className="sb-list">
              {activeSidebarList.map((t, i) => {
                const isPlayingThis = playingTrack?.id === t.id
                const isLiked = !!likedIds[t.id]
                const isQueue = sidebarTab === 'queue'
                const dragging = rowDrag?.list === 'queue' && rowDrag.from === i
                const dropTarget = rowDrag?.list === 'queue' && rowDrag.over === i && rowDrag.from !== i
                return (
                  <div
                    key={t.id}
                    className={
                      'sb-row' +
                      (isPlayingThis ? ' on' : '') +
                      (isQueue ? ' sb-queue-row' : '') +
                      (dragging ? ' dragging' : '') +
                      (dropTarget ? ' drag-over' : '')
                    }
                    onClick={() => playTrack(t, i)}
                    onContextMenu={(e) => openRowMenu(e, t, isQueue ? 'queue' : 'favorites')}
                    draggable={isQueue && !isPlayingThis}
                    onDragStart={(e) => {
                      if (!isQueue || isPlayingThis) return
                      e.stopPropagation()
                      try {
                        e.dataTransfer.effectAllowed = 'move'
                        e.dataTransfer.setData('application/x-sonix-row', String(i))
                      } catch {}
                      rowDragRef.current = { list: 'queue', from: i }
                      setRowDrag({ list: 'queue', from: i, over: i })
                    }}
                    onDragOver={(e) => {
                      if (!isQueue) return
                      const d = rowDragRef.current
                      if (!d || d.list !== 'queue') return
                      e.preventDefault()
                      e.stopPropagation()
                      try {
                        e.dataTransfer.dropEffect = 'move'
                      } catch {}
                      setRowDrag((prev) => (prev && prev.list === 'queue' && prev.over !== i ? { ...prev, over: i } : prev))
                    }}
                    onDrop={(e) => {
                      if (!isQueue) return
                      const d = rowDragRef.current
                      if (!d || d.list !== 'queue') return
                      e.preventDefault()
                      e.stopPropagation()
                      moveQueueItem(d.from, i)
                      endRowDrag()
                    }}
                    onDragEnd={() => {
                      if (rowDragRef.current) endRowDrag()
                    }}
                  >
                    {isQueue && !isPlayingThis && (
                      <span className="sb-grip" aria-hidden="true">
                        <Icon name="grip" size={12} />
                      </span>
                    )}
                    <img
                      key={t.id}
                      src={getArtworkUrl(t)}
                      alt=""
                      onError={(e) => handleImageFallback(e, t)}
                    />
                    <div className="sb-meta">
                      <div className="sb-t">{t.title}</div>
                      <div className="sb-a">{t.artist}</div>
                    </div>
                    {isPlayingThis && (
                      <div className="eq-bars">
                        <span /><span /><span /><span />
                      </div>
                    )}
                    <div className="sb-row-actions">
                      <button
                        className={'sb-act' + (isLiked ? ' liked' : '')}
                        title={isLiked ? 'Remove from favorites' : 'Add to favorites'}
                        onClick={(e) => {
                          e.stopPropagation()
                          toggleLike(t)
                        }}
                      >
                        <Icon name="heart" size={13} filled={isLiked} />
                      </button>
                      <button
                        className="sb-act"
                        title="Song options"
                        onClick={(e) => openRowMenu(e, t, isQueue ? 'queue' : 'favorites')}
                      >
                        <Icon name="more" size={15} />
                      </button>
                    </div>
                  </div>
                )
              })}
              {sidebarTab === 'likes' && likedTracks.length === 0 && (
                <div className="sb-msg">No liked songs yet. Press the heart button on any track to save it here!</div>
              )}
              {sidebarTab === 'queue' && results.length > 1 && (
                <div className="sb-hint">Drag rows to reorder the queue. Right-click for more options.</div>
              )}
              {sidebarTab === 'queue' && msg && (
                <div className={'sb-msg' + (searching ? ' searching' : '')}>
                  {searching && <DotSpinner size={18} />}
                  <span>{msg}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= THEME 1 & 2: 3D COVERFLOW OR LYRICS STAGE ================= */}
      {(themeId === 1 || themeId === 2) && (
        <>
          {!lyricsMode ? (
            <div className={'flow' + sbClass}>
              {results.map((t, i) => {
                const d = i - focusIdx
                if (Math.abs(d) > 4) return null
                return <CoverCard key={t.id} t={t} i={i} d={d} onPick={onPickCard} />
              })}
            </div>
          ) : (
            renderSharedLyricsStage()
          )}

          {themeId === 2 && !lyricsMode && (
            <div className={'arc-progress-wrap' + sbClass}>
              <span className="arc-time">{fmt(time)}</span>
              <svg
                className="arc-svg"
                viewBox="0 0 540 50"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect()
                  seekTo((e.clientX - rect.left) / rect.width)
                }}
              >
                <path
                  d="M 10 12 Q 270 46 530 12"
                  fill="none"
                  stroke="rgba(255,255,255,0.2)"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                />
                <path
                  d="M 10 12 Q 270 46 530 12"
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  pathLength={100}
                  strokeDasharray={100}
                  strokeDashoffset={100 - progress * 100}
                />
              </svg>
              <span className="arc-time">-{fmt(Math.max(0, totalDur - time))}</span>
            </div>
          )}
        </>
      )}

      {/* ================= THEME 3: CIRCULAR DIAL + LEFT VOLUME ARC + SMOOTH RADIAL WHEEL ================= */}
      {themeId === 3 && (
        <>
          {!lyricsMode ? (
            <div
              className={'dial-stage' + sbClass}
              onWheel={(e) => {
                if ((e.target as HTMLElement)?.closest('.vol-arc-zone')) {
                  e.stopPropagation()
                  changeVolume(volume + (e.deltaY < 0 ? 0.06 : -0.06))
                }
              }}
            >
              <div className="dial-center">
                <svg
                  className="dial-ring-svg"
                  viewBox="0 0 360 360"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect()
                    const x = ((e.clientX - rect.left) / rect.width) * 360
                    const y = ((e.clientY - rect.top) / rect.height) * 360
                    const dx = x - 180
                    const dy = y - 180
                    const dist = Math.sqrt(dx * dx + dy * dy)
                    let deg = (Math.atan2(dy, dx) * 180) / Math.PI
                    if (deg < 0) deg += 360

                    if (dist > 148 && deg >= 130 && deg <= 230) {
                      const vRatio = (deg - 142) / 76
                      changeVolume(vRatio)
                      return
                    }

                    const seekDeg = (deg - 135 + 360) % 360
                    seekTo(seekDeg / 360)
                  }}
                >
                  <g className="vol-arc-zone">
                    <path
                      d="M 52.3 279.7 A 162 162 0 0 1 52.3 80.3"
                      fill="none"
                      stroke="rgba(255,255,255,0.16)"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                    />
                    <path
                      d="M 52.3 279.7 A 162 162 0 0 1 52.3 80.3"
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth="4.5"
                      strokeLinecap="round"
                      pathLength={100}
                      strokeDasharray={100}
                      strokeDashoffset={100 - effectiveVol * 100}
                    />
                    <circle
                      cx={volKnobX}
                      cy={volKnobY}
                      r="5.5"
                      fill="#ffffff"
                      stroke="var(--accent)"
                      strokeWidth="2"
                    />
                  </g>

                  <circle
                    cx="180"
                    cy="180"
                    r="134"
                    fill="none"
                    stroke="rgba(255,255,255,0.18)"
                    strokeWidth="4"
                  />
                  <circle
                    cx="180"
                    cy="180"
                    r="134"
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth="5"
                    strokeLinecap="round"
                    pathLength={100}
                    strokeDasharray={100}
                    strokeDashoffset={100 - progress * 100}
                    transform="rotate(135 180 180)"
                  />
                </svg>

                <button
                  className="vol-arc-ico top"
                  onClick={() => changeVolume(Math.min(1, volume + 0.12))}
                  title="Volume Up"
                >
                  <Icon name="volume" size={16} />
                </button>
                <button
                  className="vol-arc-ico bottom"
                  onClick={toggleMute}
                  title="Mute / Unmute"
                >
                  <Icon name={muted ? 'mute' : 'volume'} size={16} />
                </button>

                <div className="dial-art-wrap" onClick={togglePlay}>
                  <img
                    key={displayTrack?.id || 'dial-art'}
                    src={getArtworkUrl(displayTrack)}
                    alt=""
                    onError={(e) => handleImageFallback(e, displayTrack)}
                  />
                  <div className="dial-meta-overlay">
                    <div className="dial-title">{displayTrack?.title}</div>
                    <div className="dial-artist">{displayTrack?.artist}</div>
                    <div className="dial-time">
                      <span>{fmtPad(time)}</span>
                      <span>{fmtPad(totalDur)}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="radial-wheel">
                {results.map((t, i) => {
                  const d = i - focusIdx
                  if (Math.abs(d) > 3) return null
                  const angleDeg = d * 21
                  const isFocused = hoverWheelIdx === i || (hoverWheelIdx === null && d === 0)
                  const r = 154
                  return (
                    <div
                      key={t.id}
                      className={'wheel-item' + (isFocused ? ' active' : '')}
                      style={{
                        transform: `rotate(${angleDeg}deg) translateX(${r}px)`,
                        opacity: 1 - Math.abs(d) * 0.16,
                      }}
                      onMouseEnter={() => setHoverWheelIdx(i)}
                      onMouseLeave={() => setHoverWheelIdx(null)}
                      onClick={() => {
                        setFocusIdx(i)
                        playTrack(t, i)
                      }}
                    >
                      <img
                        key={t.id}
                        src={getArtworkUrl(t)}
                        alt=""
                        onError={(e) => handleImageFallback(e, t)}
                      />
                      <span className="wheel-label">{t.title}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          ) : (
            renderSharedLyricsStage()
          )}
        </>
      )}

      {/* ================= THEME 5: VINYL SLEEVE STUDIO ================= */}
      {themeId === 5 && (
        <>
          {!lyricsMode ? (
            <div className={'vinyl-studio-stage' + sbClass}>
              <div className="vinyl-sleeve-assembly" onClick={togglePlay}>
                <div className="vinyl-sleeve-box">
                  <img
                    key={displayTrack?.id || 'vinyl-sleeve-art'}
                    src={getArtworkUrl(displayTrack)}
                    alt=""
                    onError={(e) => handleImageFallback(e, displayTrack)}
                  />
                  <div className="vinyl-sleeve-spine" />
                </div>
                <div className={'vinyl-disc' + (playing ? ' spinning' : '')}>
                  <div className="vinyl-grooves" />
                  <div className="vinyl-center-label">
                    <img
                      key={displayTrack?.id ? `vinyl-label-${displayTrack.id}` : 'vinyl-label-art'}
                      src={getArtworkUrl(displayTrack)}
                      alt=""
                      onError={(e) => handleImageFallback(e, displayTrack)}
                    />
                    <span className="vinyl-hole" />
                  </div>
                </div>
              </div>

              <div className="vinyl-meta-panel">
                <div className="vinyl-badge">● ANALOG STUDIO MASTER</div>
                <div className="vinyl-title">{displayTrack?.title ?? 'Select a Track'}</div>
                <div className="vinyl-artist">
                  {displayTrack?.artist} — <span>{displayTrack?.album}</span>
                </div>

                <div
                  className="vinyl-scrubber"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect()
                    seekTo((e.clientX - rect.left) / rect.width)
                  }}
                >
                  <div className="vinyl-scrubber-fill" style={{ width: `${progress * 100}%` }} />
                  <div className="vinyl-scrubber-knob" style={{ left: `${progress * 100}%` }} />
                </div>
                <div className="vinyl-time-row">
                  <span>{fmtPad(time)}</span>
                  <span>-{fmtPad(Math.max(0, totalDur - time))}</span>
                </div>
              </div>
            </div>
          ) : (
            renderSharedLyricsStage()
          )}
        </>
      )}

      {/* ================= THEME 6: NEON CYBER DECK (REAL FFT SPECTRUM VISUALIZER!) ================= */}
      {themeId === 6 && (
        <>
          {!lyricsMode ? (
            <div className={'cyber-deck-stage' + sbClass}>
              <div className="cyber-main-card">
                <div className="cyber-art-frame" onClick={togglePlay}>
                  <img
                    key={displayTrack?.id || 'cyber-art'}
                    src={getArtworkUrl(displayTrack)}
                    alt=""
                    onError={(e) => handleImageFallback(e, displayTrack)}
                  />
                  <div className="cyber-corner tl" />
                  <div className="cyber-corner br" />
                </div>

                <div className="cyber-info">
                  <div className="cyber-tag">
                    SYS.AUDIO // {dspPreset.toUpperCase()} // LIVE FFT
                  </div>
                  <div className="cyber-title">{displayTrack?.title}</div>
                  <div className="cyber-artist">{displayTrack?.artist}</div>

                  {/* 28-Bar Real Web Audio FFT Spectrum Analyzer */}
                  <div
                    ref={spectrumRef}
                    className="cyber-spectrum"
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect()
                      seekTo((e.clientX - rect.left) / rect.width)
                    }}
                    title="Click anywhere on spectrum to seek"
                  >
                    {SPECTRUM_SLOTS.map((idx) => (
                      <span key={idx} className="spec-bar" />
                    ))}
                  </div>

                  <div className="cyber-times">
                    <span>T+{fmtPad(time)}</span>
                    <span>DUR//{fmtPad(totalDur)}</span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            renderSharedLyricsStage()
          )}
        </>
      )}

      {/* ================= THEME 7: EDITORIAL SPLIT STAGE ================= */}
      {themeId === 7 && (
        <div className={'editorial-stage' + sbClass}>
          <div className="ed-left-column">
            <div className="ed-kicker">FEATURED TRACK // {displayTrack?.album}</div>
            <div className="ed-big-title">{displayTrack?.title}</div>
            <div className="ed-big-artist">BY {displayTrack?.artist?.toUpperCase()}</div>

            <div className="ed-inline-lyrics">
              {activeLine >= 0 && lines[activeLine] ? (
                <motion.div
                  key={activeLine}
                  className="ed-lyric-quote"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                >
                  “{lines[activeLine].text}”
                </motion.div>
              ) : (
                <div className="ed-lyric-quote dim">
                  {loadingLyrics ? 'Syncing editorial lyrics…' : 'Instrumental / Ready'}
                </div>
              )}
            </div>
          </div>

          <div className="ed-right-portrait" onClick={togglePlay}>
            <img
              key={displayTrack?.id || 'ed-portrait-art'}
              src={getArtworkUrl(displayTrack)}
              alt=""
              onError={(e) => handleImageFallback(e, displayTrack)}
            />
            <div className="ed-portrait-caption">
              <span>{fmtPad(time)}</span>
              <div
                className="ed-mini-bar"
                onClick={(e) => {
                  e.stopPropagation()
                  const rect = e.currentTarget.getBoundingClientRect()
                  seekTo((e.clientX - rect.left) / rect.width)
                }}
              >
                <div style={{ width: `${progress * 100}%` }} />
              </div>
              <span>{fmtPad(totalDur)}</span>
            </div>
          </div>
        </div>
      )}

      {/* ================= THEME 8: FLOATING BENTO GRID ================= */}
      {themeId === 8 && (
        <div className={'bento-stage' + sbClass}>
          <div className="bento-tile bento-art-tile" onClick={togglePlay}>
            <img
              key={displayTrack?.id || 'bento-art'}
              src={getArtworkUrl(displayTrack)}
              alt=""
              onError={(e) => handleImageFallback(e, displayTrack)}
            />
            <div className="bento-art-overlay">
              <span className="bento-badge">NOW PLAYING</span>
              <div className="bento-t">{displayTrack?.title}</div>
              <div className="bento-a">{displayTrack?.artist}</div>
            </div>
          </div>

          <div className="bento-tile bento-lyrics-tile">
            <div className="bento-tile-head">
              <span className="title-with-icon"><Icon name="chat" size={13} /> LIVE LYRICS</span>
              <button className="bento-mini-btn" onClick={cycleOtherLyrics}>
                Switch Version
              </button>
            </div>
            <ChalkGlitchBackdrop activeLine={activeLine} prevText={prevLineText} />
            <div className="bento-lyrics-body">
              <AnimatePresence mode="wait">
                {activeLine >= 0 && lines[activeLine] ? (
                  <StageLyricPhrase
                    key={activeLine}
                    line={lines[activeLine]}
                    time={lt}
                    nextTime={nextLineTime}
                    themeId={themeId}
                  />
                ) : (
                  <div className="ib-lyric-wait">
                    {loadingLyrics ? 'SYNCING…' : 'Instrumental / Ready'}
                  </div>
                )}
              </AnimatePresence>
            </div>
          </div>

          <div className="bento-tile bento-queue-tile">
            <div className="bento-tile-head">
              <span>UP NEXT QUEUE</span>
              <span>{results.length} TRACKS</span>
            </div>
            <div className="bento-queue-list">
              {results.slice(0, 8).map((t, i) => (
                <div
                  key={t.id}
                  className={'bento-q-row' + (playingTrack?.id === t.id ? ' on' : '')}
                  onClick={() => playTrack(t, i)}
                >
                  <img
                    key={t.id}
                    src={getArtworkUrl(t)}
                    alt=""
                    onError={(e) => handleImageFallback(e, t)}
                  />
                  <div className="bento-q-meta">
                    <div className="bento-qt">{t.title}</div>
                    <div className="bento-qa">{t.artist}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================= THEME 9: CINEMA ZEN MODE ================= */}
      {themeId === 9 && (
        <div className="cinema-zen-stage">
          <div className="cinema-now-floating" onClick={togglePlay}>
            <img
              key={displayTrack?.id || 'cinema-art'}
              src={getArtworkUrl(displayTrack)}
              alt=""
              onError={(e) => handleImageFallback(e, displayTrack)}
            />
            <div>
              <div className="cin-t">{displayTrack?.title}</div>
              <div className="cin-a">{displayTrack?.artist}</div>
            </div>
          </div>

          <div className="cinema-subtitle-box">
            <AnimatePresence mode="wait">
              {activeLine >= 0 && lines[activeLine] ? (
                <motion.div
                  key={activeLine}
                  className="cinema-subtitle-line"
                  initial={{ opacity: 0, y: 14, filter: 'blur(4px)' }}
                  animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, y: -10, filter: 'blur(4px)' }}
                  transition={{ duration: 0.25 }}
                >
                  {lines[activeLine].text}
                </motion.div>
              ) : (
                <div className="cinema-subtitle-line dim">
                  {loadingLyrics ? 'Loading subtitles…' : 'Instrumental / Ready'}
                </div>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}

      {/* ================= BOTTOM HUD & PLAYER BARS (ALL THEMES EXCEPT 4) ================= */}
      {themeId !== 4 && (
        <div className={'bottom-area' + sbClass}>
          <AnimatePresence>
            {syncPopupOpen && (
              <motion.div
                className="sync-popup"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
              >
                <span>Lyric Offset: {offset > 0 ? `+${offset}` : offset}s</span>
                <button onClick={() => setOffset((o) => Number((o - 0.5).toFixed(1)))}>−0.5s</button>
                <button onClick={() => setOffset(0)}>Reset</button>
                <button onClick={() => setOffset((o) => Number((o + 0.5).toFixed(1)))}>+0.5s</button>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="hud-dots-row">
            <div className="dots-pill">
              {lyricsMode && (
                <button
                  className={'hud-svg-btn eye-btn' + (hideStageCard ? ' active' : '')}
                  onClick={() => setHideStageCard(!hideStageCard)}
                  title="Hide/Show Album Card"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" /><circle cx="12" cy="12" r="3" /></svg>
                </button>
              )}
              {([1, 2, 3, 4, 5, 6, 7, 8, 9] as ThemeId[]).map((n) => (
                <button
                  type="button"
                  key={n}
                  className={'dot' + (n === themeId ? ' on' : '')}
                  onClick={() => setThemeId(n)}
                  aria-label={`Switch to ${THEMES[n].name}`}
                  aria-pressed={n === themeId}
                  title={THEMES[n].name}
                />
              ))}
            </div>
            <div className="hud-tools">
              <div className="hud-tools-tray" role="toolbar" aria-label="Quick tools">
                <button
                  className={'hud-svg-btn' + (dspPreset !== 'normal' ? ' active pill' : '')}
                  onClick={() => setFxOpen(!fxOpen)}
                  title="Audio Effects (Slowed + Reverb / Bass Boost)"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" /><line x1="12" y1="21" x2="12" y2="12" /><line x1="12" y1="8" x2="12" y2="3" /><line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" /><line x1="1" y1="14" x2="7" y2="14" /><line x1="9" y1="8" x2="15" y2="8" /><line x1="17" y1="16" x2="23" y2="16" /></svg>
                  {dspPreset !== 'normal' && <span>{dspPreset}</span>}
                </button>
                <button
                  className="hud-svg-btn"
                  onClick={() => fetchRadioMixForCurrent(false)}
                  title="Add Endless Radio Mix for Current Song"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="2" /><path d="M16.2 7.8a6 6 0 0 1 0 8.4" /><path d="M7.8 16.2a6 6 0 0 1 0-8.4" /><path d="M19.1 4.9a10 10 0 0 1 0 14.2" /><path d="M4.9 19.1a10 10 0 0 1 0-14.2" /></svg>
                </button>
                <button
                  className={'hud-svg-btn download-progress-btn' + (downloadingTrack ? ' active' : '')}
                  onClick={downloadCurrentTrack}
                  title={
                    !downloadingTrack
                      ? 'Save Song to Offline Library'
                      : downloadProgress?.phase === 'resolving'
                        ? 'Finding audio stream…'
                        : downloadProgress?.percent === null || !downloadProgress
                          ? 'Downloading…'
                          : `Downloading ${downloadProgress.percent}%`
                  }
                  aria-label={
                    downloadingTrack
                      ? downloadProgress?.percent === null || !downloadProgress
                        ? 'Downloading current song'
                        : `Downloading current song, ${downloadProgress.percent}%`
                      : 'Save current song to offline library'
                  }
                  aria-busy={downloadingTrack}
                  disabled={downloadingTrack || !displayTrack}
                >
                  {downloadingTrack ? (
                    <>
                      <span className={'download-progress-ring' + (downloadProgress?.percent == null ? ' indeterminate' : '')} aria-hidden="true">
                        <svg viewBox="0 0 24 24">
                          <circle className="download-progress-track" cx="12" cy="12" r="9" />
                          <circle
                            className="download-progress-value"
                            cx="12"
                            cy="12"
                            r="9"
                            style={{
                              strokeDasharray: `${2 * Math.PI * 9}`,
                              strokeDashoffset: `${2 * Math.PI * 9 * (1 - (downloadProgress?.percent ?? 0) / 100)}`,
                            }}
                          />
                        </svg>
                      </span>
                      <span>{downloadProgress?.percent == null ? '…' : `${downloadProgress.percent}%`}</span>
                    </>
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                  )}
                </button>
                <button
                  className={'hud-svg-btn' + (sleepRemaining !== null ? ' active pill' : '')}
                  onClick={cycleSleepTimer}
                  title="Sleep Timer (Click to cycle: 15m -> 30m -> 60m -> Off)"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><polyline points="12 7 12 12 15 14" /></svg>
                  {sleepRemaining !== null && <span>{`${Math.ceil(sleepRemaining / 60)}m`}</span>}
                </button>
                {window.sonix && (
                  <button
                    className={'hud-svg-btn' + (libOpen ? ' active' : '')}
                    onClick={() => setLibOpen(!libOpen)}
                    title="Music Library (Ctrl+L)"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                    </svg>
                  </button>
                )}
                <button className="hud-svg-btn" onClick={() => setSettingsOpen(true)} title="Settings & Updates">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
                </button>
              </div>
            </div>
          </div>

          {/* Dedicated High-Visibility Scrubber Bar above the player pill in Themes 1, 6, 8 */}
          {(themeId === 1 || themeId === 6 || themeId === 8) && (
            <div className="pill-top-scrubber-wrap">
              <span className="scrubber-time">{fmtPad(time)}</span>
              {canDecodeWaveform(playingTrack?.src) ? (
                <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center' }}>
                  <WaveformBar
                    trackId={playingTrack?.id}
                    src={playingTrack?.src}
                    progress={progress}
                    onSeek={seekTo}
                  />
                </div>
              ) : (
                <PillScrubber progress={progress} onSeek={seekTo} />
              )}
              <span className="scrubber-time">
                -{fmtPad(Math.max(0, totalDur - time))}
              </span>
            </div>
          )}

          {themeId === 1 || themeId === 6 || themeId === 8 ? (
            <>
            <GlassDock bend={glassBend} bounce={glassBounce} blur={glassBlur} art={displayTrack ? getArtworkUrl(displayTrack) : ''}>
            <div className="ib-pill-bar">
              <LiquidMotion anchor="bottom" className="liquid-circle">
                <button
                  className={'ib-ctl queue-mode-btn' + (shuffle ? ' active' : '')}
                  onClick={() => setShuffle(!shuffle)}
                  title={shuffle ? 'Shuffle: ON' : 'Shuffle: OFF'}
                >
                  <ShuffleIcon size={15} />
                </button>
              </LiquidMotion>
              <LiquidMotion anchor="bottom" className="liquid-circle">
                <button
                  className={'ib-ctl queue-mode-btn' + (repeatMode !== 'off' ? ' active' : '')}
                  onClick={cycleRepeatMode}
                  title={`Repeat: ${repeatMode === 'one' ? 'Repeat 1 Song' : repeatMode === 'all' ? 'Repeat All' : 'OFF'}`}
                >
                  <RepeatIcon mode={repeatMode} size={15} />
                </button>
              </LiquidMotion>
              <LiquidMotion anchor="bottom" className="liquid-circle">
                <AbLoopButton abLoop={abLoop} onCycle={cycleAbLoop} />
              </LiquidMotion>
              <LiquidMotion anchor="bottom" className="liquid-circle">
                <button className="ib-ctl" onClick={playPrev} title="Previous">
                  <PrevIcon size={16} />
                </button>
              </LiquidMotion>
              <LiquidMotion anchor="center" className="liquid-circle">
                <button className="ib-ctl play-pause" onClick={togglePlay} title={playing ? 'Pause' : 'Play'}>
                  {loadingAudio ? <span className="play-spinner" /> : playing ? <PauseIcon size={17} /> : <PlayIcon size={17} />}
                </button>
              </LiquidMotion>
              <LiquidMotion anchor="bottom" className="liquid-circle">
                <button className="ib-ctl" onClick={() => playNext()} title="Next">
                  <NextIcon size={16} />
                </button>
              </LiquidMotion>

              <LiquidMotion anchor="bottom" className="liquid-dock-item" squash={0.025} maxStretch={0.02} magnetDistance={1.5}>
                <div className="ib-track-box">
                  <img
                    key={displayTrack?.id || displayTrack?.videoId || 'bottom-track-art'}
                    src={getArtworkUrl(displayTrack)}
                    alt=""
                    onError={(e) => handleImageFallback(e, displayTrack)}
                  />
                  <div className="ib-track-meta">
                    <div className="ib-t">{displayTrack?.title ?? 'Select a song'}</div>
                    <div className="ib-a">
                      {displayTrack?.artist} — {displayTrack?.album}
                    </div>
                  </div>
                  <LiquidMotion anchor="bottom" className="liquid-circle">
                    <button
                      className={'ib-sub-btn' + (likedIds[displayTrack?.id || ''] ? ' liked' : '')}
                      onClick={() => toggleLike(displayTrack)}
                      title="Favorite"
                    >
                      <Icon name="heart" size={15} filled={!!likedIds[displayTrack?.id || '']} />
                    </button>
                  </LiquidMotion>
                  <LiquidMotion anchor="bottom" className="liquid-circle">
                    <button
                      className="ib-sub-btn"
                      onClick={() => setSyncPopupOpen(!syncPopupOpen)}
                      title="Lyric Sync Offset"
                    >
                      •••
                    </button>
                  </LiquidMotion>
                </div>
              </LiquidMotion>

              <LiquidMotion anchor="bottom" className="liquid-circle">
                <button
                  className={'ib-ico-btn' + (lyricsMode ? ' active' : '')}
                  onClick={() => setLyricsMode(!lyricsMode)}
                  title="Toggle Lyrics Stage (L)"
                >
                  <Icon name="chat" size={15} />
                </button>
              </LiquidMotion>
              <LiquidMotion anchor="bottom" className="liquid-circle">
                <button
                  className={'ib-ico-btn' + (!sidebarVisible ? ' active' : '')}
                  onClick={() => setSidebarVisible(!sidebarVisible)}
                  title="Toggle Left Tracklist"
                >
                  <Icon name="panel" size={15} />
                </button>
              </LiquidMotion>
              <VolumeControl volume={volume} muted={muted} onChange={changeVolume} onToggle={toggleMute} />
                </div>
              </GlassDock>
              <button
                className={'glass-tuner-btn' + (glassTunerOpen ? ' on' : '')}
                onClick={() => setGlassTunerOpen((o) => !o)}
                title="Liquid glass: blur, bending & bounce"
              >
                <Icon name="sparkles" size={13} />
              </button>
              {glassTunerOpen && (
                <div className="glass-tuner" onClick={(e) => e.stopPropagation()}>
                  <div className="gt-title">Liquid Glass</div>
                  {(
                    [
                      ['Blur', glassBlur, setGlassBlur, 0, 1, 0.02, (v: number) => `${Math.round(v * 100)}%`],
                      ['Bending', glassBend, setGlassBend, 0, 120, 2, (v: number) => `${Math.round(v)}`],
                      ['Bounce', glassBounce, setGlassBounce, 0.5, 2, 0.05, (v: number) => `${v.toFixed(2)}×`],
                    ] as [string, number, (v: number) => void, number, number, number, (v: number) => string][]
                  ).map(([label, val, set, min, max, step, fmt]) => (
                    <label className="gt-row" key={label}>
                      <span className="gt-name">{label}</span>
                      <input
                        type="range"
                        min={min}
                        max={max}
                        step={step}
                        value={val}
                        onChange={(e) => set(+e.target.value)}
                      />
                      <span className="gt-val">{fmt(val)}</span>
                    </label>
                  ))}
                  <button
                    className="gt-reset"
                    onClick={() => {
                      setGlassBlur(0.35)
                      setGlassBend(55)
                      setGlassBounce(1.15)
                    }}
                  >
                    Reset
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="ib-minimal-bar">
              {themeId === 2 && displayTrack && (
                <div className="min-song-header">
                  <div className="min-t">{displayTrack.title}</div>
                  <div className="min-a">
                    {displayTrack.artist} — {displayTrack.album}
                  </div>
                </div>
              )}
              <div className="min-three-clusters">
                <div className="min-cluster">
                  <LiquidMotion anchor="bottom" className="liquid-circle">
                    <button
                      className={'ib-ctl queue-mode-btn' + (shuffle ? ' active' : '')}
                      onClick={() => setShuffle(!shuffle)}
                      title={shuffle ? 'Shuffle: ON' : 'Shuffle: OFF'}
                    >
                      <ShuffleIcon size={14} />
                    </button>
                  </LiquidMotion>
                  <LiquidMotion anchor="bottom" className="liquid-circle">
                    <button
                      className={'ib-ctl queue-mode-btn' + (repeatMode !== 'off' ? ' active' : '')}
                      onClick={cycleRepeatMode}
                      title={`Repeat: ${repeatMode === 'one' ? 'Repeat 1 Song' : repeatMode === 'all' ? 'Repeat All' : 'OFF'}`}
                    >
                      <RepeatIcon mode={repeatMode} size={14} />
                    </button>
                  </LiquidMotion>
                  <LiquidMotion anchor="bottom" className="liquid-circle">
                    <AbLoopButton abLoop={abLoop} onCycle={cycleAbLoop} />
                  </LiquidMotion>
                  <LiquidMotion anchor="bottom" className="liquid-circle">
                    <button
                      className={'ib-ctl heart-toggle' + (likedIds[displayTrack?.id || ''] ? ' liked-txt' : '')}
                      onClick={() => toggleLike(displayTrack)}
                      title="Favorite"
                    >
                      <Icon name="heart" size={15} filled={!!likedIds[displayTrack?.id || '']} />
                    </button>
                  </LiquidMotion>
                </div>

                <div className="min-cluster center-transport">
                  <LiquidMotion anchor="bottom" className="liquid-circle">
                    <button className="circle-transport-btn" onClick={playPrev} title="Previous">
                      <PrevIcon size={15} />
                    </button>
                  </LiquidMotion>
                  <LiquidMotion anchor="center" className="liquid-circle">
                    <button
                      className={themeId === 2 ? 'orange-circle-play' : 'circle-transport-btn main'}
                      onClick={togglePlay}
                      title={playing ? 'Pause' : 'Play'}
                    >
                      {loadingAudio ? <span className="play-spinner" /> : playing ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
                    </button>
                  </LiquidMotion>
                  <LiquidMotion anchor="bottom" className="liquid-circle">
                    <button className="circle-transport-btn" onClick={() => playNext()} title="Next">
                      <NextIcon size={15} />
                    </button>
                  </LiquidMotion>
                </div>

                <div className="min-cluster">
                  <LiquidMotion anchor="bottom" className="liquid-circle">
                    <button
                      className={'ib-ico-btn' + (lyricsMode ? ' active' : '')}
                      onClick={() => setLyricsMode(!lyricsMode)}
                      title="Toggle Lyrics Stage"
                    >
                      <Icon name="chat" size={15} />
                    </button>
                  </LiquidMotion>
                  <LiquidMotion anchor="bottom" className="liquid-circle">
                    <button
                      className={'ib-ico-btn' + (!sidebarVisible ? ' active' : '')}
                      onClick={() => setSidebarVisible(!sidebarVisible)}
                      title="Toggle Sidebar"
                    >
                      <Icon name="panel" size={15} />
                    </button>
                  </LiquidMotion>
                  <LiquidMotion anchor="bottom" className="liquid-circle">
                    <button
                      className="ib-ico-btn"
                      onClick={() => setSyncPopupOpen(!syncPopupOpen)}
                      title="Lyric Sync Offset"
                    >
                      •••
                    </button>
                  </LiquidMotion>
                  {themeId !== 3 && themeId !== 7 && (
                    <VolumeControl volume={volume} muted={muted} onChange={changeVolume} onToggle={toggleMute} />
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= THEME 4: COMPACT CORNER CARD + EXPANDABLE DRAWER ================= */}
      {themeId === 4 && (
        <div className="corner-widget">
          <AnimatePresence>
            {drawerOpen && (
              <motion.div
                className="corner-drawer"
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: 640, opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 210, damping: 26 }}
              >
                <div className="drawer-wheel">
                  {results.map((t, i) => {
                    const d = i - focusIdx
                    if (Math.abs(d) > 3) return null
                    const angleRad = (d * 28 * Math.PI) / 180
                    const x = -Math.round((1 - Math.cos(angleRad)) * 45) - (d === 0 ? 8 : 0)
                    const y = Math.round(Math.sin(angleRad) * 95)
                    const rot = d * -12
                    const scale = d === 0 ? 1.12 : Math.max(0.76, 0.95 - Math.abs(d) * 0.08)
                    const isPlayingThis = playingTrack?.id === t.id
                    return (
                      <div
                        key={t.id}
                        className={'dw-item' + (isPlayingThis || d === 0 ? ' on' : '')}
                        style={{
                          transform: `translate(${x}px, ${y}px) rotate(${rot}deg) scale(${scale})`,
                          opacity: 1 - Math.abs(d) * 0.16,
                          zIndex: 10 - Math.abs(d),
                        }}
                        onClick={() => playTrack(t, i)}
                      >
                        <img
                        key={t.id}
                        src={getArtworkUrl(t)}
                        alt=""
                        onError={(e) => handleImageFallback(e, t)}
                      />
                      </div>
                    )
                  })}
                </div>

                <div className="drawer-lyrics-box">
                  <div className="dl-badge title-with-icon"><Icon name="chat" size={13} /> LYRICS</div>
                  <ChalkGlitchBackdrop activeLine={activeLine} prevText={prevLineText} />
                  <AnimatePresence mode="wait">
                    {activeLine >= 0 && lines[activeLine] ? (
                      <StageLyricPhrase
                        key={activeLine}
                        line={lines[activeLine]}
                        time={lt}
                        nextTime={nextLineTime}
                        themeId={themeId}
                      />
                    ) : (
                      <div className="ib-lyric-wait glitch-text" data-text="WAITING FOR?">
                        {loadingLyrics ? 'WAITING FOR…' : 'Instrumental / Ready'}
                      </div>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="corner-card">
            <button
              className="drawer-toggle-handle"
              onClick={() => setDrawerOpen(!drawerOpen)}
              title={drawerOpen ? 'Collapse Drawer' : 'Expand Lyrics & Queue Drawer'}
            >
              {drawerOpen ? '›' : '‹'}
            </button>

            <LiquidMotion anchor="bottom" className="liquid-dock-art" squash={0.035} maxStretch={0.025} magnetDistance={1.5}>
              <div className="cc-art-wrap" onClick={togglePlay}>
                <img
                  key={displayTrack?.id || 'corner-art'}
                  src={getArtworkUrl(displayTrack)}
                  alt=""
                  onError={(e) => handleImageFallback(e, displayTrack)}
                />
              </div>
            </LiquidMotion>

            <div className="cc-body">
              <div className="cc-now-row">
                <span className="cc-now-badge">● NOW PLAYING</span>
                <button className="cc-pin-btn" onClick={() => setThemeId(5)} title="Switch to Theme 5">
                  <Icon name="pin" size={13} />
                </button>
              </div>
              <div className="cc-title">{displayTrack?.title ?? 'No Track'}</div>
              <div className="cc-artist">{displayTrack?.artist}</div>

              <div
                className="cc-prog-bar"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect()
                  seekTo((e.clientX - rect.left) / rect.width)
                }}
              >
                <div className="cc-prog-fill" style={{ width: `${progress * 100}%` }} />
              </div>
              <div className="cc-times">
                <span>{fmtPad(time)}</span>
                <span>{fmtPad(totalDur)}</span>
              </div>

              <div className="cc-controls">
                <LiquidMotion anchor="bottom" className="liquid-circle">
                  <button
                    className={'ib-ctl queue-mode-btn' + (shuffle ? ' active' : '')}
                    onClick={() => setShuffle(!shuffle)}
                    title={shuffle ? 'Shuffle: ON' : 'Shuffle: OFF'}
                  >
                    <ShuffleIcon size={14} />
                  </button>
                </LiquidMotion>
                <LiquidMotion anchor="bottom" className="liquid-circle">
                  <button className="ib-ctl" onClick={playPrev} title="Previous">
                    <PrevIcon size={14} />
                  </button>
                </LiquidMotion>
                <LiquidMotion anchor="center" className="liquid-circle">
                  <button className="cc-play-btn" onClick={togglePlay} title={playing ? 'Pause' : 'Play'}>
                    {loadingAudio ? <span className="play-spinner" /> : playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
                  </button>
                </LiquidMotion>
                <LiquidMotion anchor="bottom" className="liquid-circle">
                  <button className="ib-ctl" onClick={() => playNext()} title="Next">
                    <NextIcon size={14} />
                  </button>
                </LiquidMotion>
                <LiquidMotion anchor="bottom" className="liquid-circle">
                  <button
                    className={'ib-ctl queue-mode-btn' + (repeatMode !== 'off' ? ' active' : '')}
                    onClick={cycleRepeatMode}
                    title={`Repeat: ${repeatMode === 'one' ? 'Repeat 1 Song' : repeatMode === 'all' ? 'Repeat All' : 'OFF'}`}
                  >
                    <RepeatIcon mode={repeatMode} size={14} />
                  </button>
                </LiquidMotion>
                <LiquidMotion anchor="bottom" className="liquid-circle">
                  <AbLoopButton abLoop={abLoop} onCycle={cycleAbLoop} />
                </LiquidMotion>
              </div>

              <div className="cc-footer-icons">
                <VolumeControl volume={volume} muted={muted} onChange={changeVolume} onToggle={toggleMute} />
                <button className="ib-ico-btn" onClick={() => setDrawerOpen(!drawerOpen)} title="Toggle Lyrics Drawer"><Icon name="chat" size={15} /></button>
                <button className="ib-ico-btn" onClick={() => setFxOpen(!fxOpen)} title="Audio Effects"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" /><line x1="12" y1="21" x2="12" y2="12" /><line x1="12" y1="8" x2="12" y2="3" /><line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" /><line x1="1" y1="14" x2="7" y2="14" /><line x1="9" y1="8" x2="15" y2="8" /><line x1="17" y1="16" x2="23" y2="16" /></svg></button>
                <button className="ib-ico-btn" onClick={() => setSettingsOpen(true)} title="Settings"><Icon name="gear" size={15} /></button>
                <button className="ib-ico-btn" onClick={() => setThemeId(5)} title="Next Theme"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg></button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= SONG OPTIONS MENU (queue, favorites, library, playlists) ================= */}
      {rowMenu && (
        <div
          className="row-menu"
          style={{ left: rowMenu.x, top: rowMenu.y }}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="row-menu-head">
            <div className="row-menu-title">{rowMenu.track.title}</div>
            <div className="row-menu-sub">{rowMenu.track.artist}</div>
          </div>
          <button
            className="row-menu-item"
            onClick={() => {
              putNextInQueue(rowMenu.track)
              closeRowMenu()
            }}
          >
            <Icon name="play" size={13} /> Play next
          </button>
          <button
            className="row-menu-item"
            onClick={() => {
              addToQueueEnd(rowMenu.track)
              closeRowMenu()
            }}
          >
            <Icon name="plus" size={14} /> Add to queue
          </button>
          <button
            className={'row-menu-item' + (rowSubOpen ? ' open' : '')}
            onClick={() => setRowSubOpen((o) => !o)}
          >
            <Icon name="list" size={13} /> Add to playlist
            <span className="row-menu-arrow">
              <Icon name="chevron-right" size={13} />
            </span>
          </button>
          {rowSubOpen && (
            <div className="row-menu-sub-list">
              {playlists.length === 0 && <div className="row-menu-empty">No playlists yet</div>}
              {playlists.map((p) => {
                const already = p.tracks.some((x) => x.id === rowMenu.track.id)
                return (
                  <button
                    key={p.id}
                    className="row-menu-item sub"
                    onClick={() => {
                      if (!already) addTrackToPlaylist(p.id, rowMenu.track)
                      closeRowMenu()
                    }}
                  >
                    <Icon name={already ? 'check' : 'note'} size={13} />
                    <span className="row-menu-ellipsis">{p.name}</span>
                    <span className="row-menu-count">{p.tracks.length}</span>
                  </button>
                )
              })}
              <button
                className="row-menu-item sub new"
                onClick={() => {
                  const track = rowMenu.track
                  addTrackToNewPlaylist(track)
                  closeRowMenu()
                }}
              >
                <Icon name="plus" size={13} /> New playlist
              </button>
            </div>
          )}
          <div className="row-menu-sep" />
          <button
            className="row-menu-item"
            onClick={() => {
              toggleLike(rowMenu.track)
              closeRowMenu()
            }}
          >
            <Icon name="heart" size={13} filled={!!likedIds[rowMenu.track.id]} />{' '}
            {likedIds[rowMenu.track.id] ? 'Remove from favorites' : 'Add to favorites'}
          </button>
          {rowMenu.source === 'playlist' && rowMenu.playlistId && (
            <button
              className="row-menu-item danger"
              onClick={() => {
                removeTrackFromPlaylist(rowMenu.playlistId!, rowMenu.track.id)
                showToast(`Removed "${rowMenu.track.title}" from the playlist`)
                closeRowMenu()
              }}
            >
              <Icon name="x" size={13} /> Remove from playlist
            </button>
          )}
          {rowMenu.source === 'queue' && (
            <button
              className="row-menu-item danger"
              disabled={playingTrack?.id === rowMenu.track.id}
              title={playingTrack?.id === rowMenu.track.id ? "The song that's playing stays in the queue" : undefined}
              onClick={() => {
                removeFromQueue(rowMenu.track)
                closeRowMenu()
              }}
            >
              <Icon name="trash" size={13} /> Remove from queue
            </button>
          )}
        </div>
      )}

      {/* ================= KEYBOARD SHORTCUTS CHEAT SHEET ================= */}
      <AnimatePresence>
        {helpOpen && (
          <motion.div
            className="studio-modal-backdrop help-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setHelpOpen(false)}
          >
            <motion.div
              className="studio-modal-card help-card"
              initial={{ scale: 0.94, y: 16 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.94, y: 16 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="sm-header">
                <div>
                  <div className="sm-title title-with-icon"><Icon name="help" size={17} /> Keyboard Shortcuts</div>
                  <div className="sm-sub">Quick keys that work anywhere in the player</div>
                </div>
                <button className="top-pill icon-pill" onClick={() => setHelpOpen(false)} title="Close (Esc)">
                  <Icon name="x" size={14} />
                </button>
              </div>
              <div className="help-grid">
                {(
                  [
                    ['1 – 9', 'Switch to theme 1 to 9'],
                    ['Space', 'Play or pause'],
                    ['← / →', 'Skip back / forward 5 seconds'],
                    ['↑ / ↓', 'Volume up / down'],
                    ['M', 'Mute or unmute'],
                    ['L', 'Toggle the lyrics stage'],
                    ['A', 'Set, engage or clear the A-B loop'],
                    ['/', 'Open or close search'],
                    ['Ctrl + F', 'Open or close search'],
                    ['Ctrl + L', 'Open your Music Library'],
                    ['Ctrl + Shift + S', 'Save a lyric card image'],
                    ['Esc', 'Close menus and pop-ups'],
                    ['?', 'Show or hide this list'],
                  ] as [string, string][]
                ).map(([key, desc]) => (
                  <div className="help-row" key={key}>
                    <kbd>{key}</kbd>
                    <span>{desc}</span>
                  </div>
                ))}
              </div>
              <div className="set-note">
                Shortcuts pause while you are typing in a text box. Global hotkeys (Ctrl + Alt + …) are in Settings →
                System.
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <WrappedModal
        open={wrappedOpen}
        onClose={() => setWrappedOpen(false)}
        log={wrappedLog}
        totalPlays={Object.values(playStats.plays).reduce((s, e) => s + e.n, 0)}
        autoShow={wrappedAutoShow}
        onToggleAutoShow={setWrappedAutoShow}
        topTrackTitle={topTracks[0] ? `${topTracks[0].t.title} — ${topTracks[0].t.artist}` : undefined}
      />

      {showSplash && <OpeningSplash onDone={() => setShowSplash(false)} />}
    </div>
  )
}