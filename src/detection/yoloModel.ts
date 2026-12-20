import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm'
import { classifyBallNet, type BallProposal } from './ballNet'
import { readBallPattern } from './ballPattern'
import runtimeUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'

const cologneNumbers = [8, 10, 2, 15, 7, 14, 6, 13, 5, 12, 4, 11, 3, 0, 1, 9]

const colorLabels = [
  { color: '黒', numbers: [8] },
  { color: '青', numbers: [2, 10] },
  { color: '緑', numbers: [6, 14] },
  { color: 'オレンジ', numbers: [5, 13] },
  { color: '赤', numbers: [3, 7, 11, 15] },
  { color: '白', numbers: [] },
  { color: '黄', numbers: [1, 9] },
]

type Detection = {
  x: number; y: number; width: number; height: number; score: number; classIndex: number
}

function overlap(a: Detection, b: Detection) {
  const width = Math.max(0, Math.min(a.x + a.width / 2, b.x + b.width / 2) -
    Math.max(a.x - a.width / 2, b.x - b.width / 2))
  const height = Math.max(0, Math.min(a.y + a.height / 2, b.y + b.height / 2) -
    Math.max(a.y - a.height / 2, b.y - b.height / 2))
  const intersection = width * height
  return intersection / (a.width * a.height + b.width * b.height - intersection)
}

export async function detectWithModel(model: File, image: ImageBitmap, requestProposals: () => Promise<BallProposal[]>) {
  env.wasm.numThreads = 1
  env.wasm.wasmPaths = { wasm: runtimeUrl }
  const session = await InferenceSession.create(await model.arrayBuffer(), { executionProviders: ['wasm'] })
  try {
    const [input] = session.inputMetadata
    const isBallNet = input?.isTensor && input.type === 'float32' &&
      input.shape.length === 4 && input.shape[1] === 3 && input.shape[2] === 32 && input.shape[3] === 32 &&
      ['kind', 'family', 'stripe'].every(name => session.outputNames.includes(name))
    if (isBallNet) return await classifyBallNet(session, image, await requestProposals())

    if (!input?.isTensor || input.type !== 'float32' || input.shape.length !== 4 ||
        input.shape[1] !== 3 || session.inputNames.length !== 1) {
      throw new Error('Expected a YOLOv8 RGB float32 ONNX input')
    }
    const [height, width] = input.shape.slice(2).map(value => typeof value === 'number' && value > 0 ? value : 640)
    if (width > 2048 || height > 2048) throw new Error('Model input is too large')

    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas 2D unavailable')
    const scale = Math.min(width / image.width, height / image.height)
    const offsetX = (width - scale * image.width) / 2
    const offsetY = (height - scale * image.height) / 2
    context.fillStyle = '#727272'
    context.fillRect(0, 0, width, height)
    context.drawImage(image, offsetX, offsetY, image.width * scale, image.height * scale)
    const rgba = context.getImageData(0, 0, width, height).data
    const plane = width * height
    const rgb = new Float32Array(plane * 3)
    for (let i = 0; i < plane; i++) {
      rgb[i] = rgba[4 * i] / 255
      rgb[i + plane] = rgba[4 * i + 1] / 255
      rgb[i + 2 * plane] = rgba[4 * i + 2] / 255
    }

    const inputTensor = new Tensor('float32', rgb, [1, 3, height, width])
    const outputs = await session.run({ [input.name]: inputTensor })
    try {
      const isSupportedChannelCount = (count: number) =>
        count === 4 + cologneNumbers.length || count === 4 + colorLabels.length
      const output = Object.values(outputs).find(value =>
        value.type === 'float32' && value.dims.length === 3 && value.dims[0] === 1 &&
        (isSupportedChannelCount(value.dims[1]) || isSupportedChannelCount(value.dims[2])))
      if (!output || !(output.data instanceof Float32Array)) {
        throw new Error('対応する7色版またはCologne v9のYOLOv8 ONNXファイルを選んでください。')
      }

      const channelsFirst = isSupportedChannelCount(output.dims[1])
      const channels = output.dims[channelsFirst ? 1 : 2]
      const classCount = channels - 4
      const count = output.dims[channelsFirst ? 2 : 1]
      const values = output.data
      const candidates: Detection[] = []
      for (let i = 0; i < count; i++) {
        const value = (channel: number) => values[channelsFirst ? channel * count + i : i * channels + channel]
        let best = 0
        for (let index = 1; index < classCount; index++) {
          if (value(4 + index) > value(4 + best)) best = index
        }
        const score = value(4 + best)
        const x = (value(0) - offsetX) / (image.width * scale)
        const y = (value(1) - offsetY) / (image.height * scale)
        const boxWidth = value(2) / (image.width * scale)
        const boxHeight = value(3) / (image.height * scale)
        if (score >= .35 && score <= 1 && x >= 0 && x <= 1 && y >= 0 && y <= 1 && boxWidth > 0 && boxHeight > 0) {
          candidates.push({ x, y, width: boxWidth, height: boxHeight, score, classIndex: best })
        }
      }
      const detections: Detection[] = []
      for (const candidate of candidates.sort((a, b) => b.score - a.score)) {
        if (!detections.some(other => overlap(candidate, other) > .45)) detections.push(candidate)
      }
      const strongestWhite = detections.find(detection => detection.classIndex === 5)
      return detections.map(detection => {
        if (classCount === cologneNumbers.length) {
          const number = cologneNumbers[detection.classIndex]
          return {
            ...detection,
            type: number === 0 ? 'cue' as const : number > 8 ? 'stripe' as const : 'solid' as const,
            numbers: number === 0 ? [] : [number],
            color: undefined,
          }
        }
        const color = colorLabels[detection.classIndex]
        const type = detection === strongestWhite ? 'cue' :
          detection.classIndex === 0 ? 'solid' :
          detection.classIndex === 5 ? 'unknown' : readBallPattern(image, detection)
        return {
          ...detection,
          type,
          numbers: color.numbers,
          color: color.color,
        }
      })
    } finally {
      for (const tensor of Object.values(outputs)) tensor.dispose()
      inputTensor.dispose()
    }
  } finally {
    await session.release()
  }
}
