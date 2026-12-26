import { useEffect, useState } from 'react'

// Visual replica of Scene-1.mp4: crisp geometric letters → staggered left-to-right jelly/bubble
// inflation wave (with dark inner counters preserved!) → vertical squash-stretch finale to full height.
const LETTERS = ['S', 'O', 'N', 'I', 'X']
// Tightly kerned wordmark matching MORPH's compact horizontal rhythm
const LETTER_X = [428, 520, 616, 686, 756]

export function OpeningSplash({ onDone }: { onDone: () => void }) {
  const [exiting, setExiting] = useState(false)

  useEffect(() => {
    const tExit = window.setTimeout(() => setExiting(true), 2320)
    const tDone = window.setTimeout(onDone, 2720)
    return () => {
      window.clearTimeout(tExit)
      window.clearTimeout(tDone)
    }
  }, [onDone])

  return (
    <div
      className={'sonix-jelly-splash' + (exiting ? ' is-exiting' : '')}
      onClick={() => {
        setExiting(true)
        window.setTimeout(onDone, 220)
      }}
      role="presentation"
      aria-hidden="true"
    >
      <style>{`
        .sonix-jelly-splash {
          position: fixed;
          inset: 0;
          z-index: 999999;
          background: #0e0e2a;
          display: flex;
          align-items: center;
          justify-content: center;
          overflow: hidden;
          cursor: pointer;
          opacity: 1;
          transition: opacity 0.4s cubic-bezier(0.22, 1, 0.36, 1), transform 0.4s cubic-bezier(0.22, 1, 0.36, 1);
          pointer-events: auto;
        }
        .sonix-jelly-splash.is-exiting {
          opacity: 0;
          transform: scale(1.04);
          pointer-events: none;
        }
        .sonix-jelly-svg {
          width: 100vw;
          height: 100vh;
          overflow: visible;
          display: block;
        }
        .sonix-j-letter {
          font-family: 'Inter', 'Segoe UI', 'Helvetica Neue', Arial, system-ui, sans-serif;
          font-weight: 800;
          font-size: 98px;
          fill: #00b7ff;
          stroke: #00b7ff;
          stroke-width: 0px;
          stroke-linejoin: round;
          stroke-linecap: round;
          paint-order: stroke fill;
          text-anchor: middle;
          dominant-baseline: central;
          transform-box: fill-box;
          transform-origin: center center;
          will-change: transform, stroke-width;
        }

        /*
         * Calibrated stroke-width so the letters inflate into chunky rounded bubbles
         * while keeping crisp dark inner slits/counters (just like MORPH in Scene-1.mp4).
         */
        @keyframes sonixJellyStroke {
          0%, 13% {
            stroke-width: 0px;
          }
          21% {
            stroke-width: 16px;
          }
          29% {
            stroke-width: 11px;
          }
          38%, 63% {
            stroke-width: 13px;
          }
          74% {
            stroke-width: 15px;
          }
          88%, 100% {
            stroke-width: 16px;
          }
        }

        @keyframes sonixJellyTransform {
          0%, 13% {
            transform: translate3d(0, 0, 0) scale(1, 1) rotate(0deg);
          }
          20% {
            transform: translate3d(0, -10px, 0) scale(1.18, 1.48) rotate(-2.2deg);
          }
          27% {
            transform: translate3d(0, 5px, 0) scale(1.14, 1.02) rotate(1.4deg);
          }
          33% {
            transform: translate3d(0, -3px, 0) scale(1.06, 1.22) rotate(-0.7deg);
          }
          40%, 62% {
            transform: translate3d(0, 0, 0) scale(1.08, 1.18) rotate(0deg);
          }
          66% {
            transform: translate3d(0, 9px, 0) scale(1.10, 1.04) rotate(0deg);
          }
          74% {
            transform: translate3d(0, -10px, 0) scale(1.38, 2.75) rotate(0deg);
          }
          86% {
            transform: translate3d(0, -4px, 0) scale(1.62, 4.45) rotate(0deg);
          }
          100% {
            transform: translate3d(0, 0, 0) scale(1.74, 5.15) rotate(0deg);
          }
        }

        .sonix-j-0 {
          animation:
            sonixJellyStroke 2.24s ease-in-out 0.00s both,
            sonixJellyTransform 2.24s ease-in-out 0.00s both;
        }
        .sonix-j-1 {
          animation:
            sonixJellyStroke 2.24s ease-in-out 0.08s both,
            sonixJellyTransform 2.24s ease-in-out 0.08s both;
        }
        .sonix-j-2 {
          animation:
            sonixJellyStroke 2.24s ease-in-out 0.16s both,
            sonixJellyTransform 2.24s ease-in-out 0.16s both;
        }
        .sonix-j-3 {
          animation:
            sonixJellyStroke 2.24s ease-in-out 0.24s both,
            sonixJellyTransform 2.24s ease-in-out 0.24s both;
        }
        .sonix-j-4 {
          animation:
            sonixJellyStroke 2.24s ease-in-out 0.32s both,
            sonixJellyTransform 2.24s ease-in-out 0.32s both;
        }

        /* Spread the group horizontally during the finale stretch so letters stay readable */
        @keyframes sonixJellyWordmarkSpread {
          0%, 62% {
            transform: scale(1, 1);
          }
          76% {
            transform: scale(1.42, 1.0);
          }
          100% {
            transform: scale(2.02, 1.04);
          }
        }
        .sonix-jelly-group {
          transform-origin: 592px 200px;
          animation: sonixJellyWordmarkSpread 2.24s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
      `}</style>
      <svg
        className="sonix-jelly-svg"
        viewBox="0 0 1200 400"
        preserveAspectRatio="xMidYMid meet"
      >
        <g className="sonix-jelly-group">
          {LETTERS.map((ch, idx) => (
            <text
              key={ch + idx}
              x={LETTER_X[idx]}
              y={200}
              className={`sonix-j-letter sonix-j-${idx}`}
            >
              {ch}
            </text>
          ))}
        </g>
      </svg>
    </div>
  )
}
