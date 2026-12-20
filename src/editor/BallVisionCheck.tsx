import { useCallback, useEffect, useRef, useState } from 'react'
import { prepareBallCrop } from '../detection/analyzePhoto'
import { cropFingerprint, loadVisionCheckpoint, markVisionRunning, saveVisionCheckpoint, wasVisionInterrupted } from '../detection/visionCheckpoint'
import type { VisionMessage, VisionSuggestion } from '../detection/visionResult'
import type { Point } from '../shots'
import type { Ball } from './ball'

const labels = { cue: '手球', solid: 'ソリッド', stripe: 'ストライプ', unknown: '未判定' }
type Result = { ball: Ball; suggestion: VisionSuggestion }

function infer(worker: Worker, crop: Blob, signal: AbortSignal, safeMode: boolean, onProgress: (loading: boolean) => void) {
  return new Promise<VisionSuggestion>((resolve, reject) => {
    const abort = () => {
      clear()
      reject(signal.reason)
    }
    const timeout = window.setTimeout(() => {
      clear()
      reject(new Error('画像LLMの応答が止まりました。確認済みの結果から再開できます。'))
    }, 120_000)
    const clear = () => {
      window.clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
      worker.onmessage = null
      worker.onerror = null
    }
    if (signal.aborted) return abort()
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = ({ data }: MessageEvent<VisionMessage>) => {
      if (data.status === 'loading' || data.status === 'analyzing') {
        onProgress(data.status === 'loading')
      } else {
        clear()
        if (data.status === 'result') resolve(data.suggestion)
        else if (data.status === 'error') reject(new Error(data.message))
      }
    }
    worker.onerror = () => {
      clear()
      reject(new Error('画像LLMを起動できませんでした。'))
    }
    try {
      worker.postMessage({ crop, safeMode })
    } catch (error) {
      clear()
      reject(error)
    }
  })
}

export function BallVisionCheck({
  balls, photo, corners, radius, lensStrength, disabled, autoStart, onAutoStart, findingBalls, onFindBalls, onApply,
}: {
  balls: Ball[]
  photo: string
  corners: Point[]
  radius: number
  lensStrength: number
  disabled: boolean
  autoStart: boolean
  onAutoStart: () => void
  findingBalls: boolean
  onFindBalls: () => void
  onApply: (suggestions: Result[]) => void
}) {
  const run = useRef<AbortController | undefined>(undefined)
  const [progress, setProgress] = useState<{ count: number; total: number; loading: boolean }>()
  const [results, setResults] = useState<Result[]>([])
  const [error, setError] = useState<string>()
  const [interrupted, setInterrupted] = useState(wasVisionInterrupted)
  useEffect(() => () => run.current?.abort(), [])

  const hasCue = balls.some(ball => ball.type === 'cue')
  const applicable = results.filter(({ ball, suggestion }) =>
    balls.includes(ball) && !ball.identityReviewed && ball.type !== 'cue' && suggestion.type !== 'unknown' &&
    !(hasCue && suggestion.type === 'cue') &&
    (suggestion.type !== ball.type || suggestion.number !== undefined && suggestion.number !== ball.number))
  const firstCue = applicable.find(({ suggestion }) => suggestion.type === 'cue')
  const changes = applicable.filter(result => result.suggestion.type !== 'cue' || result === firstCue)
  const reviewed = results.filter(({ ball }) => balls.includes(ball))

  const analyze = useCallback(async () => {
    if (run.current || disabled || !balls.length) return
    const controller = new AbortController()
    const { signal } = controller
    run.current = controller
    const checkpoint = loadVisionCheckpoint()
    const completed = results.filter(({ ball }) => balls.includes(ball))
    const remaining = balls.filter(ball => !completed.some(result => result.ball === ball))
    const safeMode = interrupted || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    markVisionRunning(true)
    setProgress({ count: completed.length, total: balls.length, loading: true })
    setResults(completed)
    setError(undefined)
    let worker: Worker | undefined
    try {
      const locate = await prepareBallCrop(photo, corners, radius, lensStrength)
      signal.throwIfAborted()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 192
      const context = canvas.getContext('2d')
      if (!context) throw new Error('球の画像を切り出せませんでした。')
      let analyzedInWorker = 0
      for (const [index, ball] of remaining.entries()) {
        const count = completed.length + index
        const { original, center, cropRadius } = locate(ball)
        context.clearRect(0, 0, 192, 192)
        context.drawImage(original, center.x - cropRadius, center.y - cropRadius,
          cropRadius * 2, cropRadius * 2, 0, 0, 192, 192)
        const crop = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
          blob => blob ? resolve(blob) : reject(new Error('球の画像を切り出せませんでした。')), 'image/png'))
        const key = await cropFingerprint(crop)
        signal.throwIfAborted()
        let suggestion = checkpoint[key]
        if (!suggestion) {
          if (analyzedInWorker >= 4) {
            worker?.terminate()
            worker = undefined
            analyzedInWorker = 0
            await new Promise(resolve => setTimeout(resolve, 150))
            signal.throwIfAborted()
          }
          worker ??= new Worker(new URL('../detection/ballVision.worker.ts', import.meta.url), { type: 'module' })
          suggestion = await infer(worker, crop, signal, safeMode,
            loading => setProgress({ count, total: balls.length, loading }))
          signal.throwIfAborted()
          analyzedInWorker++
          checkpoint[key] = suggestion
          saveVisionCheckpoint(checkpoint)
        }
        setResults(current => [...current, { ball, suggestion }])
        setProgress({ count: count + 1, total: balls.length, loading: false })
      }
      setInterrupted(false)
    } catch (error) {
      if (!signal.aborted) {
        setInterrupted(true)
        setError(error instanceof Error ? error.message : '画像LLMの解析に失敗しました。')
      }
    } finally {
      worker?.terminate()
      if (run.current === controller) {
        markVisionRunning(false)
        run.current = undefined
        if (!signal.aborted) setProgress(undefined)
      }
    }
  }, [balls, corners, disabled, interrupted, lensStrength, photo, radius, results])

  useEffect(() => {
    if (!autoStart || disabled || !balls.length) return
    onAutoStart()
    void analyze()
  }, [analyze, autoStart, balls.length, disabled, onAutoStart])


  return <div className="ball-vision-check">
    <button type="button" onClick={balls.length ? analyze : onFindBalls} disabled={disabled || Boolean(progress)}>
      {findingBalls ? '球の位置を検出中…' : !balls.length ? '球を検出して画像LLMで推定' :
        reviewed.length > 0 && reviewed.length < balls.length ? '残りの球の確認を再開' : '画像LLMで全球を一括確認'}
    </button>
    {progress && <>
      <progress value={progress.count} max={progress.total} aria-label="画像LLMの解析進捗" />
      <p role="status">{progress.loading ? 'モデルを準備中… ' : '確認中 '} {progress.count} / {progress.total} 球</p>
      <button type="button" onClick={() => { run.current?.abort(); setProgress(undefined) }}>解析を中止</button>
    </>}
    {interrupted && !progress && <p role="status">前回の解析が中断されました。同じ配置で再実行すると、保存済みの候補を再利用します。</p>}
    {error && <p role="status">{error}</p>}
    {reviewed.length > 0 && <details>
      <summary>画像LLMの結果 {reviewed.length} 球</summary>
      <ol className="ball-vision-results">
        {reviewed.map(({ ball, suggestion }) => <li key={ball.id}>
          {balls.indexOf(ball) + 1}球目 · {labels[ball.type]} → {labels[suggestion.type]}
          {suggestion.number !== undefined && `・${suggestion.number}番`}
          {ball.identityReviewed && '（手動確認済み）'}
        </li>)}
      </ol>
    </details>}
    {changes.length > 0 && !progress && <button type="button" disabled={disabled}
      onClick={() => { onApply(changes); setResults([]) }}>
      LLM候補を一括反映（{changes.length}球）
    </button>}
  </div>
}
