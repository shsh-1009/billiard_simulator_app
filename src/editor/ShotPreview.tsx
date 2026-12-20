import { useEffect, useId, useRef, useState } from 'react'
import { cloth, findShots, pockets, tableSize, type Point, type Shot } from '../shots'
import type { Ball } from './ball'

const ballColors = { cue: '#f8f6e7', solid: '#e4ee65', stripe: '#f8eecb', unknown: '#b4c4c8' }
const ballTypes = {
  cue: { label: '手球', marker: '手' },
  solid: { label: 'ソリッド', marker: 'S' },
  stripe: { label: 'ストライプ', marker: '縞' },
  unknown: { label: '未判定', marker: '?' },
}
const tableDepth = cloth.bottom - cloth.top

function pathLength(path: Point[]) {
  return path.slice(1).reduce((sum, point, index) =>
    sum + Math.hypot(point.x - path[index].x, point.y - path[index].y), 0)
}

function pointAlong(path: Point[], distance: number) {
  for (let i = 1; i < path.length; i++) {
    const start = path[i - 1]
    const end = path[i]
    const length = Math.hypot(end.x - start.x, end.y - start.y)
    if (length > 0 && distance <= length) {
      const t = Math.max(0, distance / length)
      return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t }
    }
    distance -= length
  }
  return path[path.length - 1]
}

function ShotTable({ balls, radius, shot, tilt }: { balls: Ball[]; radius: number; shot?: Shot; tilt: number }) {
  const shading = useId()
  const [playback, setPlayback] = useState({ run: 0, progress: 0 })
  const cueLength = shot ? pathLength(shot.cuePath) : 0
  const objectLength = shot ? pathLength(shot.objectPath) : 0
  const totalLength = cueLength + objectLength
  useEffect(() => {
    if (!playback.run) return
    let frame: number
    let start: number | undefined
    const animate = (now: number) => {
      start ??= now
      const progress = Math.min(1, (now - start) / 2200)
      setPlayback(current => ({ ...current, progress }))
      if (progress < 1) frame = requestAnimationFrame(animate)
    }
    frame = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frame)
  }, [playback.run])

  const project = (point: Point, height = 0) => {
    const depth = (point.y - cloth.top) / tableDepth
    const scale = 1 / (1 + tilt * (1 - depth))
    return {
      x: tableSize.width / 2 + (point.x - tableSize.width / 2) * scale,
      y: 316 - (1 - depth) * (300 - tilt * 125) * scale - height * scale,
      scale,
    }
  }
  const polygon = (points: Point[], height = 0) => points.map(point => {
    const p = project(point, height)
    return `${p.x},${p.y}`
  }).join(' ')
  const corners = [
    { x: cloth.left, y: cloth.top }, { x: cloth.right, y: cloth.top },
    { x: cloth.right, y: cloth.bottom }, { x: cloth.left, y: cloth.bottom },
  ]
  const distance = playback.progress * totalLength
  const displayBalls = balls.map(ball => {
    if (shot && ball.type === 'cue') return { ...ball, ...pointAlong(shot.cuePath, distance) }
    if (shot && ball.id === shot.targetId) return { ...ball, ...pointAlong(shot.objectPath, distance - cueLength) }
    return ball
  }).filter(ball => !(playback.progress === 1 && ball.id === shot?.targetId))

  return <>
    <div className="shot-preview-table">
      <svg viewBox="0 0 720 365" role="img" aria-label="斜め上から見た卓とショットの経路">
        <defs>
          <radialGradient id={shading} cx="30%" cy="22%" r="80%">
            <stop offset="0%" stopColor="#fff" stopOpacity=".68" />
            <stop offset="65%" stopColor="#fff" stopOpacity="0" />
            <stop offset="100%" stopColor="#000" stopOpacity=".48" />
          </radialGradient>
        </defs>
        <polygon points={polygon(corners, -18)} fill="#111a16" stroke="#263d31" strokeWidth="11" />
        <polygon points={polygon(corners)} fill="#225b43" stroke="#967951" strokeWidth="11" strokeLinejoin="round" />
        {pockets.map(pocket => {
          const p = project(pocket)
          return <ellipse key={pocket.name} cx={p.x} cy={p.y} rx={radius * 1.65 * p.scale}
            ry={radius * 1.15 * p.scale} fill="#091310" />
        })}
        {shot && <>
          <polyline className="cue-path shot-preview-path" points={polygon(shot.cuePath)} />
          <polyline className="object-path shot-preview-path" points={polygon(shot.objectPath)} />
          {shot.objectPath.slice(1).map((point, i) => {
            const start = project(shot.objectPath[i])
            const end = project(point)
            const length = Math.hypot(end.x - start.x, end.y - start.y)
            const angle = Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI
            return length > 14 && <path key={i} d="M -6 -5 L 0 0 L -6 5" fill="none"
              stroke="#eafa63" strokeWidth="2.5"
              transform={`translate(${(start.x + end.x) / 2},${(start.y + end.y) / 2}) rotate(${angle})`} />
          })}
        </>}
        {displayBalls.sort((a, b) => a.y - b.y).map(ball => {
          const floor = project(ball)
          const p = project(ball, radius * .7)
          const size = radius * p.scale
          return <g key={ball.id}>
            <title>{ballTypes[ball.type].label}{ball.number !== undefined ? `・${ball.number}番` : ''}</title>
            <ellipse cx={floor.x + size * .2} cy={floor.y + size * .2} rx={size * .95}
              ry={size * .48} fill="#071a11" opacity=".65" />
            <circle cx={p.x} cy={p.y} r={size} fill={ballColors[ball.type]} />
            {ball.type === 'stripe' && <path d={`M ${p.x - size * .85} ${p.y} h ${size * 1.7}`}
              stroke="#8f7639" strokeWidth={size * .56} />}
            <circle cx={p.x} cy={p.y} r={size} fill={`url(#${shading})`}
              stroke={shot?.targetId === ball.id ? '#fff4a1' : '#314239'} strokeWidth="1" />
            {ball.number !== undefined && <text x={p.x} y={p.y} dy=".34em" textAnchor="middle"
              fill="#142319" fontSize={size * 1.05} fontWeight="700">{ball.number}</text>}
            <text className="shot-ball-type" x={p.x} y={floor.y + size * .45 + 16}
              textAnchor="middle" fontSize="19">{ballTypes[ball.type].marker}</text>
          </g>
        })}
      </svg>
    </div>
    <ul className="shot-ball-legend" aria-label="球の種類">
      {Object.entries(ballTypes).map(([type, { label, marker }]) => (
        <li key={type}><span style={{ backgroundColor: ballColors[type as Ball['type']] }}>{marker}</span>{label}</li>
      ))}
    </ul>
    {shot && <button type="button" className="shot-replay"
      onClick={() => setPlayback(({ run }) => ({ run: run + 1, progress: 0 }))}>
      {playback.run && playback.progress < 1 ? '最初から再生' : 'ショットを再生'}
    </button>}
  </>
}

export function ShotPreview({
  balls, diameterRatio, onDiameterChange, onEdit,
}: {
  balls: Ball[]
  diameterRatio: number
  onDiameterChange: (value: number) => void
  onEdit: () => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    heading.current?.scrollIntoView({ block: 'start' })
  }, [])
  const [includeBanks, setIncludeBanks] = useState(false)
  const [shotId, setShotId] = useState<string>()
  const [tilt, setTilt] = useState(.55)
  const radius = ((cloth.right - cloth.left) * diameterRatio) / 200
  const shots = findShots(balls, radius, includeBanks)
  const shot = shots.find(candidate => candidate.id === shotId) ?? shots[0]
  const target = shot ? balls.find(ball => ball.id === shot.targetId) : undefined

  return <section className="editor-card">
    <div className="section-heading">
      <h3 ref={heading} tabIndex={-1}>ショットの確認</h3>
      <div className="editor-actions"><button type="button" onClick={onEdit}>配置を編集</button></div>
    </div>
    <ShotTable key={`${shot?.id ?? 'empty'}-${radius}`} balls={balls} radius={radius} shot={shot} tilt={tilt} />
    <div className="shot-controls">
      <label>見る角度
        <input type="range" min=".12" max=".85" step=".01" value={tilt}
          onChange={event => setTilt(Number(event.target.value))} />
      </label>
      <label>球の直径（卓の内側の長さに対する割合）
        <select value={diameterRatio} onChange={event => onDiameterChange(Number(event.target.value))}>
          {[2.25, 3, 4, 5, 6].map(value => <option key={value} value={value}>{value}%</option>)}
        </select>
      </label>
      <label><input type="checkbox" checked={includeBanks}
        onChange={event => setIncludeBanks(event.target.checked)} />的球のクッション反射を含める</label>
      {shot ? <>
        <label>表示するコース
          <select value={shot.id} onChange={event => setShotId(event.target.value)}>
            {shots.map((candidate, index) => {
              const targetIndex = balls.findIndex(ball => ball.id === candidate.targetId)
              const number = balls[targetIndex]?.number
              const name = number ? `${number}番球` : `的球（配置順 ${targetIndex + 1}）`
              return <option key={candidate.id} value={candidate.id}>
                {index + 1}. {name} → {candidate.pocket.name}・{candidate.objectPath.length > 2 ? 'クッション1回' : '直入れ'}
              </option>
            })}
          </select>
        </label>
        <p className="editor-note">白の破線は手球、黄色の線は的球{target ? `（${ballTypes[target.type].label}）` : ''}です。カット角 約{Math.round(shot.cut)}°</p>
      </> : <p className="editor-note">この配置では通り道の空いた候補が見つかりません。</p>}
    </div>
  </section>
}
