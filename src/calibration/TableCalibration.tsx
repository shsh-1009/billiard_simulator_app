import { useEffect, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Point } from '../shots'
import { warpImage } from './warpImage'

export function TableCalibration({
  photo,
  initialCorners,
  initialLensStrength,
  onComplete,
}: {
  photo: string
  initialCorners?: Point[]
  initialLensStrength: number
  onComplete: (result: string, corners: Point[], lensStrength: number, withVision: boolean) => void
}) {
  const [corners, setCorners] = useState<Point[]>(initialCorners ?? [
    { x: 0.08, y: 0.1 },
    { x: 0.92, y: 0.1 },
    { x: 0.92, y: 0.9 },
    { x: 0.08, y: 0.9 },
  ])
  const [lensStrength, setLensStrength] = useState(initialLensStrength)
  const [working, setWorking] = useState(false)
  const [detection, setDetection] = useState<'pending' | 'found' | 'manual'>(initialCorners ? 'manual' : 'pending')

  useEffect(() => {
    if (initialCorners) return
    let cancelled = false
    let worker: Worker | undefined

    const detect = async () => {
      try {
        const image = new Image()
        image.src = photo
        await image.decode()
        if (cancelled) return
        const scale = Math.min(1, 360 / Math.max(image.naturalWidth, image.naturalHeight))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Canvas 2D unavailable')
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
        worker = new Worker(new URL('./detectCorners.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = ({ data }: MessageEvent<Point[] | undefined>) => {
          worker?.terminate()
          if (cancelled) return
          if (data) setCorners(data)
          setDetection(data ? 'found' : 'manual')
        }
        worker.onerror = () => {
          worker?.terminate()
          if (!cancelled) setDetection('manual')
        }
        worker.postMessage(pixels, [pixels.data.buffer])
      } catch {
        worker?.terminate()
        if (!cancelled) setDetection('manual')
      }
    }
    void detect()
    return () => {
      cancelled = true
      worker?.terminate()
    }
  }, [photo, initialCorners])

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
  const apply = async (withVision: boolean) => {
    setWorking(true)
    setCalibrationError(false)
    try {
      onComplete(await warpImage(photo, corners, lensStrength), corners, lensStrength, withVision)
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
        黄色い点をクッション内側の線が交わる四隅に合わせてください。中央にポケットがある長辺に、青い線を合わせてください。
      </p>
      <p role="status" className="editor-note">
        {detection === 'pending' ? '卓の四隅を検出中…' :
          detection === 'found' ? '枠を自動で配置しました。必要に応じて黄色い点を動かしてください。' :
          initialCorners ? '前回指定した四隅を表示しています。' : '卓の枠を特定できなかったため、黄色い点を手動で合わせてください。'}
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
          <polygon
            points={corners.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none"
            stroke="#d9ed4a"
            strokeWidth=".006"
          />
          {[[corners[0], corners[1]], [corners[2], corners[3]]].map(([start, end], index) => (
            <line key={index} x1={start.x} y1={start.y} x2={end.x} y2={end.y}
              stroke="#6bdcff" strokeWidth=".01" pointerEvents="none" />
          ))}
          {corners.map((p, i) => (
            <circle
              key={i}
              cx={p.x}
              cy={p.y}
              r=".025"
              fill="#d9ed4a"
              stroke="#101820"
              strokeWidth=".008"
              onPointerDown={(e) => { if (!working && detection !== 'pending') move(i, e) }}
            />
          ))}
        </svg>
      </div>
      <div className="editor-actions">
        <button type="button" disabled={working || detection === 'pending'}
          onClick={() => setCorners(([first, ...rest]) => [...rest, first])}>
          長辺と短辺を切り替える
        </button>
      </div>
      <label className="lens-setting">
        レンズのゆがみ補正
        <input type="range" min="-.16" max=".16" step=".02" value={lensStrength}
          disabled={working} onChange={event => setLensStrength(Number(event.target.value))} />
        <output>{Math.round(lensStrength * 100)}</output>
      </label>
      <p className="editor-note">補正後もクッションの線が曲がって見える場合に調整してください。</p>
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
        onClick={() => apply(false)}
        disabled={working || detection === 'pending'}
      >
        {working ? '画像を補正中…' : 'この範囲を卓として補正'}
      </button>
      <div className="editor-actions">
        <button type="button" disabled={working || detection === 'pending'} onClick={() => apply(true)}>
          補正して画像LLMで球を推定
        </button>
      </div>
      {calibrationError && (
        <p role="status" className="editor-note">
          画像を補正できませんでした。四隅を確認して再試行してください。
        </p>
      )}
    </section>
  )
}
