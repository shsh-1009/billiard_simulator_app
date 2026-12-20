import { useEffect, useRef, useState } from 'react'
import { locateBallCrop } from '../detection/analyzePhoto'
import type { VisionMessage, VisionSuggestion } from '../detection/visionResult'
import type { Point } from '../shots'
import type { Ball } from './ball'

const labels = { cue: '手球', solid: 'ソリッド', stripe: 'ストライプ', unknown: '未判定' }

export function BallVisionCheck({
  ball, photo, corners, radius, lensStrength, disabled, onApply,
}: {
  ball?: Ball
  photo: string
  corners: Point[]
  radius: number
  lensStrength: number
  disabled: boolean
  onApply: (suggestion: VisionSuggestion) => void
}) {
  const worker = useRef<Worker | undefined>(undefined)
  const request = useRef(0)
  const [preview, setPreview] = useState<{ ball: Ball; url: string }>()
  const [run, setRun] = useState<{ ball: Ball; message: VisionMessage }>()
  const busy = run?.message.status === 'loading' || run?.message.status === 'analyzing'
  const message = run?.ball === ball ? run?.message : undefined

  function stop() {
    request.current++
    worker.current?.terminate()
    worker.current = undefined
  }
  useEffect(() => stop, [])

  async function analyze() {
    if (!ball || busy || disabled) return
    const id = ++request.current
    setPreview(undefined)
    setRun({ ball, message: { status: 'loading' } })
    try {
      const { original, center, cropRadius } = await locateBallCrop(photo, corners, ball, radius, lensStrength)
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 192
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas 2D unavailable')
      context.drawImage(original, center.x - cropRadius, center.y - cropRadius,
        cropRadius * 2, cropRadius * 2, 0, 0, canvas.width, canvas.height)
      const crop = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
        blob => blob ? resolve(blob) : reject(new Error('Could not crop ball')), 'image/png'))
      if (request.current !== id) return
      setPreview({ ball, url: canvas.toDataURL('image/png') })
      const instance = worker.current ??= new Worker(new URL('../detection/ballVision.worker.ts', import.meta.url), { type: 'module' })
      instance.onmessage = ({ data }: MessageEvent<VisionMessage>) => {
        if (request.current === id) setRun({ ball, message: data })
      }
      instance.onerror = () => {
        if (request.current !== id) return
        stop()
        setRun({ ball, message: { status: 'error', message: '画像LLMを起動できませんでした。' } })
      }
      instance.postMessage(crop)
    } catch {
      if (request.current === id) setRun({ ball, message: { status: 'error', message: '球の画像を切り出せませんでした。' } })
    }
  }

  const suggestion = message?.status === 'result' ? message.suggestion : undefined
  return <div className="ball-vision-check">
    <button type="button" onClick={analyze} disabled={!ball || busy || disabled}>画像LLMで確認</button>
    {busy && <button type="button" onClick={() => { stop(); setRun(undefined); setPreview(undefined) }}>解析を中止</button>}
    {preview && preview.ball === ball &&
      <img src={preview.url} width="80" height="80" className="ball-vision-crop" alt="画像LLMが確認する球の拡大画像" />}
    <p role="status">
      {busy ? run?.message.status === 'loading' ? 'モデルを準備中…初回はダウンロードします。' : '球の画像を解析中…' :
        message?.status === 'error' ? message.message :
        suggestion ? `LLM候補 ${labels[suggestion.type]}${suggestion.number ? `・${suggestion.number}番` : ''}` :
        '選択した球の種類と、写真に写った番号を端末内で確認します。'}
    </p>
    {suggestion && suggestion.type !== 'unknown' &&
      <button type="button" onClick={() => onApply(suggestion)}>LLM候補を反映</button>}
  </div>
}
