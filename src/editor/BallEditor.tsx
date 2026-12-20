import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { BallType } from '../detection/ballDetection'
import { detectPhotoBalls, detectModelBalls, recognizeNumber } from '../detection/analyzePhoto'
import { cloth, pockets, tableSize, type Point } from '../shots'
import type { Ball } from './ball'
import { saveAnnotations } from './saveAnnotations'
import { BallVisionCheck } from './BallVisionCheck'
import { ShotPreview } from './ShotPreview'

const defaultDiameterRatio = 2.25

export function BallEditor({
  photo,
  originalPhoto,
  corners,
  lensStrength,
  onRecalibrate,
  startWithVision,
}: {
  photo: string
  originalPhoto: string
  corners: Point[]
  lensStrength: number
  onRecalibrate: () => void
  startWithVision: boolean
}) {
  const [balls, setBalls] = useState<Ball[]>([])
  const [selectedId, setSelectedId] = useState(0)
  const [detecting, setDetecting] = useState(startWithVision)
  const [initialVisionReady, setInitialVisionReady] = useState(false)
  const [predictions, setPredictions] = useState<Ball[]>()
  const detected = predictions !== undefined
  const nextId = useRef(1)
  const selected = balls.find((ball) => ball.id === selectedId)
  const typeDialog = useRef<HTMLDialogElement>(null)
  const endGesture = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => endGesture.current?.(), [])


  const moveBall = (id: number, x: number, y: number) => {
    setBalls((current) => current.map((ball) => (ball.id === id ? { ...ball, x, y } : ball)))
  }

  const openTypePicker = (id: number) => {
    setSelectedId(id)
    if (!typeDialog.current?.open) typeDialog.current?.showModal()
  }

  const beginBallGesture = (event: ReactPointerEvent<SVGGElement>, ball: Ball) => {
    if (!event.isPrimary || event.button !== 0) return
    endGesture.current?.()
    const svg = event.currentTarget.ownerSVGElement
    const { pointerId, clientX: startX, clientY: startY } = event
    let moved = false
    const movedEnough = (next: PointerEvent) =>
      Math.hypot(next.clientX - startX, next.clientY - startY) >= 7

    const move = (next: PointerEvent) => {
      if (next.pointerId !== pointerId || (!moved && !movedEnough(next))) return
      moved = true
      const rect = svg?.getBoundingClientRect()
      if (!rect) return
      const x = ((next.clientX - rect.left) / rect.width) * tableSize.width
      const y = ((next.clientY - rect.top) / rect.height) * tableSize.height
      moveBall(ball.id,
        Math.max(cloth.left + radius, Math.min(cloth.right - radius, x)),
        Math.max(cloth.top + radius, Math.min(cloth.bottom - radius, y)))
    }
    const finish = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return
      cleanup()
      if (next.type === 'pointercancel') return
      if (moved || movedEnough(next)) {
        move(next)
        setSelectedId(ball.id)
      } else {
        openTypePicker(ball.id)
      }
    }
    const cleanup = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      endGesture.current = undefined
    }
    endGesture.current = cleanup
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  const addBall = (type: BallType) => {
    const id = nextId.current++
    setBalls((current) => [...current, { id, x: 360, y: 180, type }])
    setSelectedId(id)
  }

  const updateSelected = (changes: Partial<Ball>) => {
    setBalls((current) =>
      current.map((ball) =>
        ball.id === selectedId ? { ...ball, ...changes, identityReviewed: true } : ball,
      ),
    )
  }

  const [diameterRatio, setDiameterRatio] = useState(defaultDiameterRatio)
  const [confirmed, setConfirmed] = useState(false)
  const [detectionError, setDetectionError] = useState(false)
  const [ocrState, setOcrState] = useState<{ id: number; status: 'running' | 'empty' | 'error' }>()
  const readingNumber = ocrState?.status === 'running'
  const radius = ((cloth.right - cloth.left) * diameterRatio) / 200
  const cueCount = balls.filter((ball) => ball.type === 'cue').length
  const unclassifiedCount = balls.filter((ball) => ball.type === 'unknown').length

  const recognizeSelectedNumber = async () => {
    if (!selected || selected.type === 'cue' || readingNumber) return
    const ball = selected
    setOcrState({ id: ball.id, status: 'running' })
    try {
      const numbers = await recognizeNumber(originalPhoto, corners, ball, radius, lensStrength)
      setBalls((current) =>
        current.map((item) => (item.id === ball.id ? { ...item, ocrSuggestions: numbers } : item)),
      )
      setOcrState(numbers.length ? undefined : { id: ball.id, status: 'empty' })
    } catch {
      setOcrState({ id: ball.id, status: 'error' })
    }
  }

  const [model, setModel] = useState<File>()
  const [modelError, setModelError] = useState<string>()

  const applyDetections = useCallback((result: Ball[]) => {
    setBalls(result)
    nextId.current = result.length + 1
    setSelectedId(result.find((ball) => ball.type === 'cue')?.id ?? result[0]?.id ?? 0)
    setPredictions(result)
  }, [])

  useEffect(() => {
    if (!startWithVision) return
    let cancelled = false
    const initialRadius = ((cloth.right - cloth.left) * defaultDiameterRatio) / 200
    void detectPhotoBalls(photo, initialRadius).then(result => {
      if (cancelled) return
      applyDetections(result)
      setInitialVisionReady(result.length > 0)
    }).catch(() => {
      if (!cancelled) setDetectionError(true)
    }).finally(() => {
      if (!cancelled) setDetecting(false)
    })
    return () => { cancelled = true }
  }, [applyDetections, photo, startWithVision])

  const detectWithModel = async () => {
    if (!model) return
    setDetecting(true)
    setModelError(undefined)
    setDetectionError(false)
    try {
      applyDetections(await detectModelBalls(model, originalPhoto, photo, corners, lensStrength, radius))
    } catch (error) {
      setModelError(error instanceof Error ? error.message : 'モデルの実行に失敗しました。')
    } finally {
      setDetecting(false)
    }
  }

  const autoDetect = async (withVision = false) => {
    setDetecting(true)
    setDetectionError(false)
    try {
      const result = await detectPhotoBalls(photo, radius)
      applyDetections(result)
      setInitialVisionReady(withVision && result.length > 0)
    } catch {
      setDetectionError(true)
    } finally {
      setDetecting(false)
    }
  }

  if (confirmed) {
    return <ShotPreview balls={balls} diameterRatio={diameterRatio} onDiameterChange={setDiameterRatio}
      onEdit={() => setConfirmed(false)} />
  }

  return (
    <section className="editor-card">
      <div className="section-heading">
        <div>
          <p className="eyebrow">STEP 02</p>
          <h3>ボールを配置</h3>
        </div>
        <span className="ball-count">{balls.length} 球{unclassifiedCount > 0 && ` · 種類未判定 ${unclassifiedCount}`}</span>
      </div>
      <p className="muted editor-help">
        球をタップして種類を変更し、ドラッグして位置を調整できます。
      </p>
      <div className="table-wrap">
        <svg
          className="table"
          viewBox={`0 0 ${tableSize.width} ${tableSize.height}`}
          role="group"
          aria-label="ボール配置用ビリヤード台"
        >
          <rect
            className="table-cloth"
            x={cloth.left}
            y={cloth.top}
            width={cloth.right - cloth.left}
            height={cloth.bottom - cloth.top}
          />
          <image
            href={photo}
            x={cloth.left}
            y={cloth.top}
            width={cloth.right - cloth.left}
            height={cloth.bottom - cloth.top}
            preserveAspectRatio="none"
            opacity=".65"
          />
          {pockets.map((pocket) => (
            <circle key={pocket.name} className="pocket" cx={pocket.x} cy={pocket.y} r={radius * 1.65} />
          ))}
          {balls.map((ball) => (
            <g
              key={ball.id}
              className={`ball ${ball.type} ${selectedId === ball.id ? 'selected' : ''}`}
              role="button"
              tabIndex={0}
              aria-label={ball.number ? `${ball.number}番球の種類を変更` : `配置順${balls.indexOf(ball) + 1}の球の種類を変更`}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  openTypePicker(ball.id)
                }
              }}
              onPointerDown={(event) => beginBallGesture(event, ball)}
            >
              <circle cx={ball.x} cy={ball.y} r={Math.max(15, radius)} className="ball-hit-area" />
              <circle cx={ball.x} cy={ball.y} r={radius} />
              {ball.type === 'stripe' && (
                <path className="ball-stripe" d={`M ${ball.x - radius * .82} ${ball.y} H ${ball.x + radius * .82}`}
                  strokeWidth={radius * .52} />
              )}
              {ball.type !== 'cue' && (
                <text x={ball.x} y={ball.y + 4} textAnchor="middle">
                  {ball.number}
                </text>
              )}
            </g>
          ))}
        </svg>
      </div>
      <dialog ref={typeDialog} className="ball-type-dialog" aria-labelledby="ball-type-title"
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close()
        }}>
        <div className="ball-type-content">
          <h3 id="ball-type-title">球の種類</h3>
          <div className="ball-type-options">
            {([
              ['solid', 'ソリッド'], ['stripe', 'ストライプ'], ['cue', '手球'], ['unknown', '未判定'],
            ] as const).map(([type, label]) => (
              <button key={type} type="button" aria-pressed={selected?.type === type}
                onClick={() => {
                  const number = selected?.number
                  const keepNumber = type === 'unknown' || (number !== undefined &&
                    ((type === 'solid' && number <= 8) || (type === 'stripe' && number >= 9)))
                  updateSelected({ type, number: keepNumber ? number : undefined })
                  typeDialog.current?.close()
                }}>
                {label}
              </button>
            ))}
          </div>
          <button className="ball-type-cancel" type="button" onClick={() => typeDialog.current?.close()}>
            キャンセル
          </button>
        </div>
      </dialog>
      <p className="ball-legend">白は手球、黄はソリッド、帯付きはストライプ、灰は未判定です。</p>
      <button
        className="detect-button"
        style={{
          width: '100%',
          marginTop: 14,
          padding: 14,
          border: 0,
          borderRadius: 14,
          background: '#d9ed4a',
          color: '#101820',
          fontWeight: 800,
        }}
        onClick={() => void autoDetect()}
        disabled={detecting || readingNumber}
      >
        {detecting ? '写真を解析中…' : detected ? 'もう一度自動検出' : '写真から球を自動検出'}
      </button>
      <div className="editor-actions">
        <label>
          ONNXファイル（YOLOv8・BallNet）{' '}
          <input
            type="file"
            accept=".onnx"
            disabled={detecting || readingNumber}
            onChange={(event) => {
              setModel(event.target.files?.[0])
              setModelError(undefined)
            }}
          />
        </label>
        <button type="button" onClick={detectWithModel} disabled={!model || detecting || readingNumber}>
          {detecting ? '解析中…' : 'ONNXモデルで検出'}
        </button>
      </div>
      <BallVisionCheck balls={balls} photo={originalPhoto} corners={corners} radius={radius}
        lensStrength={lensStrength} disabled={detecting || readingNumber}
        autoStart={initialVisionReady} onAutoStart={() => setInitialVisionReady(false)}
        findingBalls={detecting && !balls.length} onFindBalls={() => void autoDetect(true)}
        onApply={(results) => {
          const suggestions = new Map(results.map(({ ball, suggestion }) => [ball, suggestion]))
          setBalls(current => {
            let cueExists = current.some(ball => ball.type === 'cue')
            return current.map(ball => {
              const suggestion = suggestions.get(ball)
              if (!suggestion || ball.identityReviewed || suggestion.type === 'unknown' ||
                  suggestion.type === 'cue' && cueExists && ball.type !== 'cue') return ball
              if (suggestion.type === 'cue') cueExists = true
              const currentNumber = ball.number
              const compatible = currentNumber !== undefined &&
                ((suggestion.type === 'solid' && currentNumber <= 8) ||
                  (suggestion.type === 'stripe' && currentNumber >= 9))
              return { ...ball, type: suggestion.type,
                number: suggestion.number ?? (compatible ? currentNumber : undefined) }
            })
          })
        }} />
      {modelError && (
        <p role="status" className="editor-note">
          {modelError}
        </p>
      )}
      <div className="editor-actions">
        <button onClick={onRecalibrate} disabled={detecting || readingNumber}>
          四隅を指定し直す
        </button>
        <button onClick={() => addBall('solid')}>＋ ソリッド</button>
        <button onClick={() => addBall('stripe')}>＋ ストライプ</button>
        <button onClick={() => addBall('cue')}>＋ 手球</button>
        <button
          onClick={() => saveAnnotations(photo, diameterRatio, predictions, balls)}
          disabled={!balls.length && !detected}
        >
          画像と修正結果を保存
        </button>
      </div>
      {selected && (
        <div className="ball-settings">
          {selected.detectedColor && <span>検出色 {selected.detectedColor}</span>}
          <label>
            選択中{' '}
            <select
              value={selected.type}
              onChange={(e) =>
                updateSelected({
                  type: e.target.value as BallType,
                  number: e.target.value === 'cue' ? undefined : selected.number,
                })
              }
            >
              <option value="unknown">未判定</option>
              <option value="cue">手球</option>
              <option value="solid">ソリッド</option>
              <option value="stripe">ストライプ</option>
            </select>
          </label>
          {selected.type !== 'cue' && (
            <label>
              番号{' '}
              <input
                type="number"
                min="1"
                max="15"
                value={selected.number ?? ''}
                onChange={(e) =>
                  updateSelected({ number: e.target.value ? Number(e.target.value) : undefined })
                }
              />
            </label>
          )}
          {selected.type !== 'cue' &&
            selected.suggestions?.map((number) => (
              <button
                key={number}
                type="button"
                onClick={() => updateSelected({ number, type: number > 8 ? 'stripe' : 'solid' })}
              >
                候補 {number}番
              </button>
            ))}
          {selected.type !== 'cue' && (
            <button type="button" disabled={readingNumber || detecting} onClick={recognizeSelectedNumber}>
              {ocrState?.id === selected.id && readingNumber ? '番号を読み取り中…' : '元の写真から番号を読む'}
            </button>
          )}
          {selected.type !== 'cue' &&
            selected.ocrSuggestions?.map((number) => (
              <button
                key={number}
                type="button"
                onClick={() => updateSelected({ number, type: number > 8 ? 'stripe' : 'solid' })}
              >
                読み取り候補 {number}番
              </button>
            ))}
          <button
            className="delete-button"
            onClick={() => {
              setBalls((current) => current.filter((ball) => ball.id !== selectedId))
              setSelectedId(balls.find((ball) => ball.id !== selectedId)?.id ?? 0)
            }}
          >
            削除
          </button>
        </div>
      )}
      {ocrState && ocrState.id === selectedId && ocrState.status !== 'running' && (
        <p role="status" className="editor-note">
          {ocrState.status === 'empty'
            ? '番号を読み取れませんでした。番号が見えているか確認してください。'
            : '番号の読み取りに失敗しました。通信状況を確認して再試行してください。'}
        </p>
      )}
      {detectionError && (
        <p role="status" className="editor-note">
          写真を解析できませんでした。再試行するか、球を手動で配置してください。
        </p>
      )}
      <p className="editor-note">
        {detected && balls.length === 0
          ? '球を検出できませんでした。球の直径を確認するか、手動で追加してください。'
          : '球を選ぶと、推定した番号候補を確認できます。'}
      </p>
      <button type="button" className="shot-replay" disabled={cueCount !== 1 || balls.length < 2 || detecting || readingNumber}
        onClick={() => setConfirmed(true)}>配置を確定してコースを見る</button>
      {cueCount !== 1 || balls.length < 2 ? (
        <p className="editor-note">手球を1個、的球を1個以上配置すると確定できます。</p>
      ) : null}
    </section>
  )
}
