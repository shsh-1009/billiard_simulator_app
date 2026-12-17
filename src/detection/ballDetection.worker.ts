import { detectBalls, identifyBalls } from './ballDetection'

self.onmessage = ({ data }: MessageEvent<{ preview: ImageData; full: ImageData }>) => {
  const { preview, full } = data
  const balls = detectBalls(preview.data, preview.width, preview.height)
  self.postMessage(identifyBalls(full, balls))
}
