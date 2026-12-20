import { detectBalls, identifyBalls, refineBallCenters } from './ballDetection'

self.onmessage = ({ data }: MessageEvent<{ preview: ImageData; full: ImageData; forModel?: boolean }>) => {
  const { preview, full, forModel } = data
  const balls = detectBalls(preview.data, preview.width, preview.height, forModel)
  self.postMessage(forModel ? refineBallCenters(full, balls, true) : identifyBalls(full, balls))
}
