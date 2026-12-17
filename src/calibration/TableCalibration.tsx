import { useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Point } from '../shots'
import { warpImage } from './warpImage'

export function TableCalibration({
  photo,
  onComplete,
}: {
  photo: string
  onComplete: (result: string, corners: Point[]) => void
}) {
  const [corners, setCorners] = useState<Point[]>([
    { x: 0.08, y: 0.1 },
    { x: 0.92, y: 0.1 },
    { x: 0.92, y: 0.9 },
    { x: 0.08, y: 0.9 },
  ])
  const [working, setWorking] = useState(false)
  const move = (index: number, event: ReactPointerEvent<SVGCircleElement>) => {
    const svg = event.currentTarget.ownerSVGElement!
    const rect = svg.getBoundingClientRect()
    const update = (e: PointerEvent) =>
      setCorners((current) =>
        current.map((p, i) =>
          i === index
            ? {
                x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
                y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
              }
            : p,
        ),
      )
    event.currentTarget.setPointerCapture(event.pointerId)
    window.addEventListener('pointermove', update)
    window.addEventListener('pointerup', () => window.removeEventListener('pointermove', update), {
      once: true,
    })
  }
  const [calibrationError, setCalibrationError] = useState(false)
  const apply = async () => {
    setWorking(true)
    setCalibrationError(false)
    try {
      onComplete(await warpImage(photo, corners), corners)
    } catch {
      setCalibrationError(true)
    } finally {
      setWorking(false)
    }
  }
  return (
    <section className="editor-card calibration">
      <p className="eyebrow">STEP 01</p>
      <h3>卓の四隅を指定</h3>
      <p className="muted editor-help">
        黄色い点をクッション内側の線が交わる四隅に合わせてください。画像の横方向が卓の長辺になるように指定します。
      </p>
      <div style={{ position: 'relative', width: '100%', lineHeight: 0 }}>
        <img
          style={{ display: 'block', width: '100%', borderRadius: 16 }}
          src={photo}
          alt="補正する卓上写真"
        />
        <svg
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', touchAction: 'none' }}
          viewBox="0 0 1 1"
          preserveAspectRatio="none"
        >
          {corners.map((p, i) => (
            <circle
              key={i}
              cx={p.x}
              cy={p.y}
              r=".025"
              fill="#d9ed4a"
              stroke="#101820"
              strokeWidth=".008"
              onPointerDown={(e) => move(i, e)}
            />
          ))}
          <polygon
            points={corners.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none"
            stroke="#d9ed4a"
            strokeWidth=".006"
          />
        </svg>
      </div>
      <button
        style={{
          width: '100%',
          marginTop: 14,
          padding: 14,
          border: 0,
          borderRadius: 14,
          background: '#d9ed4a',
          fontWeight: 800,
        }}
        onClick={apply}
        disabled={working}
      >
        {working ? '画像を補正中…' : 'この範囲を卓として補正'}
      </button>
      {calibrationError && (
        <p role="status" className="editor-note">
          画像を補正できませんでした。四隅を確認して再試行してください。
        </p>
      )}
    </section>
  )
}
