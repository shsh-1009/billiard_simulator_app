import { solveHomography, projectPoint } from './homography'
import { distortPoint, undistortPoint } from './lens'
import { tableSize, type Point } from '../shots'

export async function warpImage(source: string, corners: Point[], lensStrength: number) {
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
  const aspect = original.width / original.height
  const matrix = await solveHomography(
    [
      { x: 0, y: 0 },
      { x: canvas.width, y: 0 },
      { x: canvas.width, y: canvas.height },
      { x: 0, y: canvas.height },
    ],
    corners.map(point => undistortPoint(point, lensStrength, aspect)),
  )

  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const point = distortPoint(projectPoint(matrix, { x, y }), lensStrength, aspect)
      const sx = Math.max(0, Math.min(original.width - 1, point.x * original.width))
      const sy = Math.max(0, Math.min(original.height - 1, point.y * original.height))
      const left = Math.floor(sx)
      const top = Math.floor(sy)
      const right = Math.min(left + 1, original.width - 1)
      const bottom = Math.min(top + 1, original.height - 1)
      const dx = sx - left
      const dy = sy - top
      const upperLeft = (top * original.width + left) * 4
      const upperRight = (top * original.width + right) * 4
      const lowerLeft = (bottom * original.width + left) * 4
      const lowerRight = (bottom * original.width + right) * 4
      const targetOffset = (y * canvas.width + x) * 4
      for (let channel = 0; channel < 3; channel++) {
        const upper = input.data[upperLeft + channel] * (1 - dx) + input.data[upperRight + channel] * dx
        const lower = input.data[lowerLeft + channel] * (1 - dx) + input.data[lowerRight + channel] * dx
        output.data[targetOffset + channel] = upper * (1 - dy) + lower * dy
      }
      output.data[targetOffset + 3] = 255
    }
  }
  context.putImageData(output, 0, 0)
  return canvas.toDataURL('image/jpeg', 0.88)
}
