import { projectPoint, solveHomography } from '../calibration/homography'
import { distortPoint, undistortPoint } from '../calibration/lens'
import { isPlayableDetection } from './pocketFilter'
import type { Ball } from '../editor/ball'
import { cloth, tableSize, type Point } from '../shots'
import { detectBalls, identifyBalls } from './ballDetection'
import type { detectWithModel } from './yoloModel'

export async function detectPhotoBalls(photo: string, ballRadius: number): Promise<Ball[]> {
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

  return candidates.map(candidate => ({
    x: cloth.left + candidate.x * (cloth.right - cloth.left),
    y: cloth.top + candidate.y * (cloth.bottom - cloth.top),
    type: candidate.type,
    suggestions: candidate.numbers,
  })).filter(ball => isPlayableDetection(ball, ballRadius))
    .map((ball, index) => ({ ...ball, id: index + 1 }))
}

export async function detectModelBalls(
  model: File,
  originalPhoto: string,
  correctedPhoto: string,
  corners: Point[],
  lensStrength: number,
  ballRadius: number,
): Promise<Ball[]> {
  let worker: Worker | undefined
  let bitmap: ImageBitmap | undefined
  try {
    const source = new Image()
    source.src = originalPhoto
    await source.decode()
    const aspect = source.naturalWidth / source.naturalHeight
    const originalCorners = corners.map(point => undistortPoint(point, lensStrength, aspect))
    const tableCorners = [
      { x: cloth.left, y: cloth.top },
      { x: cloth.right, y: cloth.top },
      { x: cloth.right, y: cloth.bottom },
      { x: cloth.left, y: cloth.bottom },
    ]
    const matrix = await solveHomography(originalCorners, tableCorners)
    bitmap = await createImageBitmap(source)
    const image = bitmap
    const detector = new Worker(new URL('./yoloModel.worker.ts', import.meta.url), { type: 'module' })
    worker = detector
    type Detections = Awaited<ReturnType<typeof detectWithModel>>
    const detections = await new Promise<Detections>((resolve, reject) => {
      detector.onmessage = async ({ data }: MessageEvent<{ detections: Detections } | { error: string } | { needsProposals: true }>) => {
        if ('error' in data) {
          reject(new Error(data.error))
        } else if ('detections' in data) {
          resolve(data.detections)
        } else {
          try {
            const inverse = await solveHomography(tableCorners, originalCorners)
            const project = (point: Point) => distortPoint(projectPoint(inverse, point), lensStrength, aspect)
            const candidates = await detectPhotoBalls(correctedPhoto, ballRadius)
            const proposals = candidates.map(ball => {
              const point = project(ball)
              const xEdge = project({ x: ball.x + ballRadius, y: ball.y })
              const yEdge = project({ x: ball.x, y: ball.y + ballRadius })
              const radius = Math.max(...[xEdge, yEdge].map(edge => Math.hypot(
                (edge.x - point.x) * source.naturalWidth, (edge.y - point.y) * source.naturalHeight)))
              return { ...point, radius }
            })
            detector.postMessage(proposals)
          } catch (error) {
            reject(error)
          }
        }
      }
      detector.onerror = () => reject(new Error('ONNX Runtimeの読み込みに失敗しました。'))
      detector.postMessage({ model, image }, [image])
      bitmap = undefined
    })
    const result: Ball[] = []
    for (const detection of detections) {
      const point = projectPoint(matrix, undistortPoint(detection, lensStrength, aspect))
      if (!isPlayableDetection(point, ballRadius, detection.score)) continue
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

export async function recognizeNumber(originalPhoto: string, corners: Point[], ball: Point, radius: number, lensStrength: number) {
  const { readBallNumber } = await import('./ballNumberOcr')
  const original = new Image()
  original.src = originalPhoto
  await original.decode()
  const aspect = original.naturalWidth / original.naturalHeight
  const h = await solveHomography(
    [
      { x: cloth.left, y: cloth.top },
      { x: cloth.right, y: cloth.top },
      { x: cloth.right, y: cloth.bottom },
      { x: cloth.left, y: cloth.bottom },
    ],
    corners.map(point => undistortPoint(point, lensStrength, aspect)),
  )
  const project = (point: Point) => {
    const projected = distortPoint(projectPoint(h, point), lensStrength, aspect)
    return { x: projected.x * original.naturalWidth, y: projected.y * original.naturalHeight }
  }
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
