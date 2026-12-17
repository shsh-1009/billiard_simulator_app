import { projectPoint, solveHomography } from '../calibration/homography'
import type { Ball } from '../editor/ball'
import { cloth, tableSize, type Point } from '../shots'
import { detectBalls, identifyBalls } from './ballDetection'
import type { detectWithYolo } from './yoloModel'

export async function detectPhotoBalls(photo: string): Promise<Ball[]> {
  const image = new Image()
  image.src = photo
  await image.decode()
  const canvas = document.createElement('canvas')
  const readPixels = (width: number, height: number) => {
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas 2D unavailable')
    context.drawImage(image, 0, 0, width, height)
    return context.getImageData(0, 0, width, height)
  }
  const preview = readPixels(240, 120)
  const full = readPixels(tableSize.width, tableSize.height)
  const candidates = await new Promise<ReturnType<typeof identifyBalls>>((resolve, reject) => {
    const worker = new Worker(new URL('./ballDetection.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<ReturnType<typeof identifyBalls>>) => {
      worker.terminate()
      resolve(event.data)
    }
    worker.onerror = () => {
      worker.terminate()
      reject(new Error('Ball detection worker failed'))
    }
    worker.postMessage({ preview, full })
  }).catch(() => identifyBalls(full, detectBalls(preview.data, preview.width, preview.height)))

  return candidates.map((candidate, index) => ({
    id: index + 1,
    x: cloth.left + candidate.x * (cloth.right - cloth.left),
    y: cloth.top + candidate.y * (cloth.bottom - cloth.top),
    type: candidate.type,
    suggestions: candidate.numbers,
  }))
}

export async function detectModelBalls(
  model: File,
  originalPhoto: string,
  corners: Point[],
): Promise<Ball[]> {
  let worker: Worker | undefined
  let bitmap: ImageBitmap | undefined
  try {
    const matrix = await solveHomography(corners, [
      { x: cloth.left, y: cloth.top },
      { x: cloth.right, y: cloth.top },
      { x: cloth.right, y: cloth.bottom },
      { x: cloth.left, y: cloth.bottom },
    ])
    const source = new Image()
    source.src = originalPhoto
    await source.decode()
    bitmap = await createImageBitmap(source)
    const image = bitmap
    const detector = new Worker(new URL('./yoloModel.worker.ts', import.meta.url), { type: 'module' })
    worker = detector
    type Detections = Awaited<ReturnType<typeof detectWithYolo>>
    const detections = await new Promise<Detections>((resolve, reject) => {
      detector.onmessage = ({ data }: MessageEvent<{ detections: Detections } | { error: string }>) => {
        if ('error' in data) reject(new Error(data.error))
        else resolve(data.detections)
      }
      detector.onerror = () => reject(new Error('ONNX Runtimeの読み込みに失敗しました。'))
      detector.postMessage({ model, image }, [image])
      bitmap = undefined
    })
    const result: Ball[] = []
    for (const detection of detections) {
      const point = projectPoint(matrix, detection)
      if (
        !(point.x >= cloth.left && point.x <= cloth.right && point.y >= cloth.top && point.y <= cloth.bottom)
      )
        continue
      result.push({
        ...point,
        id: result.length + 1,
        type: detection.type,
        suggestions: detection.numbers,
        detectedColor: detection.color,
      })
    }
    return result
  } finally {
    worker?.terminate()
    bitmap?.close()
  }
}

export async function recognizeNumber(originalPhoto: string, corners: Point[], ball: Point, radius: number) {
  const { readBallNumber } = await import('./ballNumberOcr')
  const original = new Image()
  original.src = originalPhoto
  await original.decode()
  const h = await solveHomography(
    [
      { x: cloth.left, y: cloth.top },
      { x: cloth.right, y: cloth.top },
      { x: cloth.right, y: cloth.bottom },
      { x: cloth.left, y: cloth.bottom },
    ],
    corners.map((p) => ({ x: p.x * original.naturalWidth, y: p.y * original.naturalHeight })),
  )
  const project = (point: Point) => projectPoint(h, point)
  const center = project(ball)
  const edgeX = project({ x: ball.x + radius, y: ball.y })
  const edgeY = project({ x: ball.x, y: ball.y + radius })
  const cropRadius = Math.max(
    10,
    1.35 *
      Math.max(
        Math.hypot(edgeX.x - center.x, edgeX.y - center.y),
        Math.hypot(edgeY.x - center.x, edgeY.y - center.y),
      ),
  )
  if (![center.x, center.y, cropRadius].every(Number.isFinite)) throw new Error('Invalid table calibration')
  return readBallNumber(originalPhoto, center, cropRadius)
}
