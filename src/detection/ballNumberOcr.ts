import { createWorker, OEM, PSM } from 'tesseract.js'
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import type { Point } from '../shots'

export async function readBallNumber(source: string, center: Point, radius: number) {
  const image = new Image()
  image.src = source
  await image.decode()

  const patch = document.createElement('canvas')
  patch.width = patch.height = 160
  const context = patch.getContext('2d')
  if (!context) throw new Error('Canvas 2D unavailable')

  const worker = await createWorker('eng', OEM.LSTM_ONLY, { workerPath, workerBlobURL: false })
  try {
    await worker.setParameters({
      tessedit_char_whitelist: '0123456789',
      tessedit_pageseg_mode: PSM.SINGLE_WORD,
    })
    const scores = new Map<number, { count: number; best: number }>()
    for (const angle of [0, 90, 180, 270, 45, 135, 225, 315]) {
      context.resetTransform()
      context.fillStyle = '#fff'
      context.fillRect(0, 0, 160, 160)
      context.translate(80, 80)
      context.rotate(angle * Math.PI / 180)
      context.beginPath()
      context.arc(0, 0, 66, 0, 2 * Math.PI)
      context.save()
      context.clip()
      context.drawImage(image, center.x - radius, center.y - radius, radius * 2, radius * 2,
        -66, -66, 132, 132)
      context.restore()

      const { data } = await worker.recognize(patch)
      const text = data.text.trim()
      if (!/^(?:[1-9]|1[0-5])$/.test(text) || data.confidence < 60) continue
      const number = Number(text)
      const previous = scores.get(number)
      scores.set(number, { count: (previous?.count ?? 0) + 1, best: Math.max(previous?.best ?? 0, data.confidence) })
    }

    return [...scores].filter(([, score]) => score.count >= 2 || score.best >= 83)
      .sort(([, a], [, b]) => b.count - a.count || b.best - a.best)
      .slice(0, 3).map(([number]) => number)
  } finally {
    await worker.terminate()
  }
}
