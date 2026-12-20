import { useEffect, useRef, useState } from 'react'
import { prepareBallCrop } from '../detection/analyzePhoto'
import type { VisionMessage, VisionSuggestion } from '../detection/visionResult'
import type { Point } from '../shots'
import type { Ball } from './ball'

const labels = { cue: '手球', solid: 'ソリッド', stripe: 'ストライプ', unknown: '未判定' }
type Result = { ball: Ball; suggestion: VisionSuggestion }

function infer(worker: Worker, crop: Blob, signal: AbortSignal, onProgress: (loading: boolean) => void) {
  return new Promise<VisionSuggestion>((resolve, reject) => {
    const abort = () => {
      clear()
      reject(signal.reason)
    }
    const clear = () => {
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
    worker.postMessage(crop)
  })
}

export function BallVisionCheck({
  balls, photo, corners, radius, lensStrength, disabled, onApply,
}: {
  balls: Ball[]
  photo: string
  corners: Point[]
  radius: number
  lensStrength: number
  disabled: boolean
  onApply: (suggestions: Result[]) => void
}) {
  const run = useRef<AbortController | undefined>(undefined)
  const [progress, setProgress] = useState<{ count: number; total: number; loading: boolean }>()
  const [results, setResults] = useState<Result[]>([])
  const [error, setError] = useState<string>()
  useEffect(() => () => run.current?.abort(), [])

  const hasCue = balls.some(ball => ball.type === 'cue')
  const applicable = results.filter(({ ball, suggestion }) =>
    balls.includes(ball) && !ball.identityReviewed && ball.type !== 'cue' && suggestion.type !== 'unknown' &&
    !(hasCue && suggestion.type === 'cue') &&
    (suggestion.type !== ball.type || suggestion.number !== undefined && suggestion.number !== ball.number))
  const firstCue = applicable.find(({ suggestion }) => suggestion.type === 'cue')
  const changes = applicable.filter(result => result.suggestion.type !== 'cue' || result === firstCue)
  const reviewed = results.filter(({ ball }) => balls.includes(ball))

  async function analyze() {
    if (run.current || disabled || !balls.length) return
    const controller = new AbortController()
    const { signal } = controller
    run.current = controller
    setProgress({ count: 0, total: balls.length, loading: true })
    setResults([])
    setError(undefined)
    let worker: Worker | undefined
    try {
      const locate = await prepareBallCrop(photo, corners, radius, lensStrength)
      signal.throwIfAborted()
      worker = new Worker(new URL('../detection/ballVision.worker.ts', import.meta.url), { type: 'module' })
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 192
      const context = canvas.getContext('2d')
      if (!context) throw new Error('球の画像を切り出せませんでした。')
      for (const [index, ball] of balls.entries()) {
        const { original, center, cropRadius } = locate(ball)
        context.clearRect(0, 0, 192, 192)
        context.drawImage(original, center.x - cropRadius, center.y - cropRadius,
          cropRadius * 2, cropRadius * 2, 0, 0, 192, 192)
        const crop = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
          blob => blob ? resolve(blob) : reject(new Error('球の画像を切り出せませんでした。')), 'image/png'))
        const suggestion = await infer(worker, crop, signal,
          loading => setProgress({ count: index, total: balls.length, loading }))
        signal.throwIfAborted()
        setResults(current => [...current, { ball, suggestion }])
        setProgress({ count: index + 1, total: balls.length, loading: false })
      }
    } catch (error) {
      if (!signal.aborted) setError(error instanceof Error ? error.message : '画像LLMの解析に失敗しました。')
    } finally {
      worker?.terminate()
      if (!signal.aborted) setProgress(undefined)
      if (run.current === controller) run.current = undefined
    }
  }

  return <div className="ball-vision-check">
    <button type="button" onClick={analyze} disabled={disabled || Boolean(progress) || !balls.length}>
      画像LLMで全球を一括確認
    </button>
    {progress && <>
      <progress value={progress.count} max={progress.total} aria-label="画像LLMの解析進捗" />
      <p role="status">{progress.loading ? 'モデルを準備中… ' : '確認中 '} {progress.count} / {progress.total} 球</p>
      <button type="button" onClick={() => { run.current?.abort(); setProgress(undefined) }}>解析を中止</button>
    </>}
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
