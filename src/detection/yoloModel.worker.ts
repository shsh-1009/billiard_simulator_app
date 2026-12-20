import { detectWithModel } from './yoloModel'
import type { BallProposal } from './ballNet'

self.onmessage = async ({ data }: MessageEvent<{ model: File; image: ImageBitmap }>) => {
  try {
    const requestProposals = () => new Promise<BallProposal[]>(resolve => {
      self.onmessage = ({ data }: MessageEvent<BallProposal[]>) => resolve(data)
      self.postMessage({ needsProposals: true })
    })
    self.postMessage({ detections: await detectWithModel(data.model, data.image, requestProposals) })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Inference failed' })
  } finally {
    data.image.close()
  }
}
