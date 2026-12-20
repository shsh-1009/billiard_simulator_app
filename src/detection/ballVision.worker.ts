import { AutoModelForVision2Seq, AutoProcessor, RawImage, TextStreamer, Tensor, env } from '@huggingface/transformers'
import { parseVisionSuggestion, type VisionMessage } from './visionResult'

const modelId = 'HuggingFaceTB/SmolVLM-256M-Instruct'
const revision = 'd039ab0d4b9311b617e8ffec1d06c8464364aeb3'
const prompt = 'Look only at the pool ball in the center of the picture. Identify its type and the number printed on it. Reply with one line in the format "solid 3", "stripe 10", "cue unknown", or "unknown unknown". If the number cannot be read, write unknown instead of the number. If the type is unclear, write unknown.'

env.allowLocalModels = false
env.backends.onnx.wasm!.numThreads = 1

let processor: Awaited<ReturnType<typeof AutoProcessor.from_pretrained>> | undefined
let model: Awaited<ReturnType<typeof AutoModelForVision2Seq.from_pretrained>> | undefined
let device: 'webgpu' | 'wasm' = 'wasm'

function report(message: VisionMessage) {
  self.postMessage(message)
}

async function load(deviceType: typeof device) {
  report({ status: 'loading' })
  processor ??= await AutoProcessor.from_pretrained(modelId, { revision })
  model = await AutoModelForVision2Seq.from_pretrained(modelId, { revision, device: deviceType, dtype: 'q4' })
  device = deviceType
}

async function unload() {
  await model?.dispose().catch(() => undefined)
  model = undefined
}

async function classify(image: RawImage) {
  if (!processor?.tokenizer || !model) throw new Error('画像モデルが読み込まれていません。')
  report({ status: 'analyzing' })
  const text = processor.apply_chat_template([{ role: 'user', content: [
    { type: 'image' }, { type: 'text', text: prompt },
  ] }], { add_generation_prompt: true })
  const input = await processor(text, [image], { do_image_splitting: false })
  let answer = ''
  const streamer = new TextStreamer(processor.tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: token => { answer += token },
  })
  let generated: unknown
  try {
    generated = await model.generate({ ...input, do_sample: false, max_new_tokens: 16, streamer })
    return parseVisionSuggestion(answer)
  } finally {
    const tensors = new Set([...Object.values(input), generated].filter(value => value instanceof Tensor))
    for (const tensor of tensors) tensor.dispose()
  }
}

self.onmessage = async ({ data }: MessageEvent<{ crop: Blob; safeMode: boolean }>) => {
  try {
    const image = await RawImage.read(data.crop)
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu
    if (!data.safeMode && !model && gpu && await gpu.requestAdapter().catch(() => undefined)) {
      try {
        await load('webgpu')
        report({ status: 'result', suggestion: await classify(image) })
        return
      } catch {
        await unload()
      }
    }
    if (!model) await load('wasm')
    try {
      report({ status: 'result', suggestion: await classify(image) })
    } catch (error) {
      if (device !== 'webgpu') throw error
      await unload()
      await load('wasm')
      report({ status: 'result', suggestion: await classify(image) })
    }
  } catch {
    report({ status: 'error', message: '画像LLMを実行できませんでした。通信状況を確認して再試行してください。' })
  }
}
