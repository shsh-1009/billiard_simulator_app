import type { BallType } from './ballDetection'

const sampleSize = 48

export function classifyBallPattern(patch: ImageData): BallType {
  const { data, width, height } = patch
  let colored = 0
  let white = 0
  let samples = 0
  const whiteAtEdge = Array<number>(24).fill(0)
  const edgeSamples = Array<number>(24).fill(0)

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (2 * x + 1) / width - 1
      const dy = (2 * y + 1) / height - 1
      const radius = Math.hypot(dx, dy)
      if (radius > .86) continue
      const offset = (y * width + x) * 4
      const channels = [data[offset], data[offset + 1], data[offset + 2]]
      const brightest = Math.max(...channels)
      const darkest = Math.min(...channels)
      const chroma = brightest - darkest
      const isWhite = darkest >= 145 && chroma <= 28 && (brightest + darkest) / 2 >= 166
      samples++
      if (chroma >= 40 && chroma >= brightest * .30) colored++
      if (isWhite) white++
      if (radius < .50) continue
      const angle = Math.atan2(dy, dx)
      const sector = Math.min(23, Math.floor((angle + Math.PI) / (Math.PI * 2) * 24))
      edgeSamples[sector]++
      if (isWhite) whiteAtEdge[sector]++
    }
  }

  if (!samples || colored / samples < .20) return 'unknown'

  // A stripe leaves broad white caps. A printed number spot or glare usually
  // occupies a smaller part of the outer ring.
  const whiteSectors = whiteAtEdge.map((count, sector) => count >= edgeSamples[sector] * .47 && count > 0)
  const oppositeCaps = whiteSectors.some((isWhite, sector) => isWhite &&
    whiteSectors[(sector + 1) % 24] &&
    [10, 11, 12, 13, 14].some(offset => whiteSectors[(sector + offset) % 24]))
  const broadCap = whiteSectors.some((isWhite, sector) => isWhite &&
    [1, 2, 3, 4].every(offset => whiteSectors[(sector + offset) % 24]))

  if ((oppositeCaps && white / samples >= .15) ||
      (broadCap && white / samples >= .23)) return 'stripe'
  if (!oppositeCaps && white / samples <= .16 &&
      colored / samples >= (broadCap ? .76 : .72)) return 'solid'
  return 'unknown'
}

export function readBallPattern(image: ImageBitmap, box: { x: number; y: number; width: number; height: number }) {
  const width = box.width * image.width
  const height = box.height * image.height
  const x = box.x * image.width - width / 2
  const y = box.y * image.height - height / 2
  if (width < 10 || height < 10 || x < 0 || y < 0 ||
      x + width > image.width || y + height > image.height) return 'unknown'

  const canvas = new OffscreenCanvas(sampleSize, sampleSize)
  const context = canvas.getContext('2d')
  if (!context) return 'unknown'
  context.drawImage(image, x, y, width, height, 0, 0, sampleSize, sampleSize)
  const type = classifyBallPattern(context.getImageData(0, 0, sampleSize, sampleSize))
  if (type !== 'unknown') return type

  // Loose model boxes can include the cloth or a shadow around the ball.
  // Retry on the center only when the full crop was inconclusive.
  const inset = .10
  context.drawImage(image, x + width * inset, y + height * inset,
    width * (1 - 2 * inset), height * (1 - 2 * inset), 0, 0, sampleSize, sampleSize)
  return classifyBallPattern(context.getImageData(0, 0, sampleSize, sampleSize))
}
