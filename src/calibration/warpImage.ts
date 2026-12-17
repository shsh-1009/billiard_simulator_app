import { solveHomography, projectPoint } from './homography'
import { tableSize, type Point } from '../shots'

export async function warpImage(source: string, corners: Point[]) {
  const image = new Image()
  image.src = source
  await image.decode()

  const original = document.createElement('canvas')
  original.width = image.naturalWidth
  original.height = image.naturalHeight
  const canvas = document.createElement('canvas')
  canvas.width = tableSize.width
  canvas.height = tableSize.height
  const originalContext = original.getContext('2d')
  const context = canvas.getContext('2d')
  if (!originalContext || !context) throw new Error('Canvas 2D unavailable')

  originalContext.drawImage(image, 0, 0)
  const input = originalContext.getImageData(0, 0, original.width, original.height)
  const output = context.createImageData(canvas.width, canvas.height)
  const matrix = await solveHomography(
    [
      { x: 0, y: 0 },
      { x: canvas.width, y: 0 },
      { x: canvas.width, y: canvas.height },
      { x: 0, y: canvas.height },
    ],
    corners.map(({ x, y }) => ({ x: x * original.width, y: y * original.height })),
  )

  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const point = projectPoint(matrix, { x, y })
      const ix = Math.max(0, Math.min(original.width - 1, Math.round(point.x)))
      const iy = Math.max(0, Math.min(original.height - 1, Math.round(point.y)))
      const sourceOffset = (iy * original.width + ix) * 4
      const targetOffset = (y * canvas.width + x) * 4
      output.data[targetOffset] = input.data[sourceOffset]
      output.data[targetOffset + 1] = input.data[sourceOffset + 1]
      output.data[targetOffset + 2] = input.data[sourceOffset + 2]
      output.data[targetOffset + 3] = 255
    }
  }
  context.putImageData(output, 0, 0)
  return canvas.toDataURL('image/jpeg', 0.88)
}
