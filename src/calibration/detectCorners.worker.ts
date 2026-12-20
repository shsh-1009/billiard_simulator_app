import { detectTableCorners } from './detectCorners'

self.onmessage = ({ data }: MessageEvent<ImageData>) => {
  self.postMessage(detectTableCorners(data))
}
