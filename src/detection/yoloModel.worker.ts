import { detectWithYolo } from './yoloModel'

self.onmessage = async ({ data }: MessageEvent<{ model: File; image: ImageBitmap }>) => {
  try {
    self.postMessage({ detections: await detectWithYolo(data.model, data.image) })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Inference failed' })
  } finally {
    data.image.close()
  }
}
