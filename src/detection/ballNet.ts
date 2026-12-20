import { Tensor, type InferenceSession } from 'onnxruntime-web/wasm'
import type { Point } from '../shots'

export type BallProposal = Point & { radius: number }

const families = [
  { color: '黄', number: 1 }, { color: '青', number: 2 },
  { color: '赤', number: 3 }, { color: 'ピンク', number: 4 },
  { color: '紫', number: 4 }, { color: 'オレンジ', number: 5 },
  { color: '緑', number: 6 }, { color: 'えんじ', number: 7 },
  { color: '黒', number: 8 },
]

function highest(values: Float32Array, offset: number, length: number) {
  let best = 0
  for (let i = 1; i < length; i++) {
    if (values[offset + i] > values[offset + best]) best = i
  }
  const max = values[offset + best]
  let sum = 0
  for (let i = 0; i < length; i++) sum += Math.exp(values[offset + i] - max)
  return { index: best, score: 1 / sum }
}

export async function classifyBallNet(session: InferenceSession, image: ImageBitmap, proposals: BallProposal[]) {
  const size = 32
  const plane = size * size
  const canvas = new OffscreenCanvas(size, size)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D unavailable')
  const accepted = []
  for (let offset = 0; offset < proposals.length; offset += 16) {
    const batch = proposals.slice(offset, offset + 16)
    const input = new Float32Array(batch.length * plane * 3)
    batch.forEach((proposal, index) => {
      const side = Math.max(2, proposal.radius) * 3
      context.fillStyle = '#808080'
      context.fillRect(0, 0, size, size)
      context.drawImage(image, proposal.x * image.width - side / 2, proposal.y * image.height - side / 2,
        side, side, 0, 0, size, size)
      const rgba = context.getImageData(0, 0, size, size).data
      for (let i = 0; i < plane; i++) {
        const start = index * 3 * plane + i
        input[start] = (rgba[4 * i + 2] - 127.5) / 255
        input[start + plane] = (rgba[4 * i + 1] - 127.5) / 255
        input[start + 2 * plane] = (rgba[4 * i] - 127.5) / 255
      }
    })

    const tensor = new Tensor('float32', input, [batch.length, 3, size, size])
    try {
      const outputs = await session.run({ [session.inputNames[0]]: tensor })
      try {
        const { kind, family, stripe } = outputs
        if (!(kind.data instanceof Float32Array) || !(family.data instanceof Float32Array) ||
            !(stripe.data instanceof Float32Array) || kind.data.length !== batch.length * 3 ||
            family.data.length !== batch.length * 9 || stripe.data.length !== batch.length) {
          throw new Error('BallNetの出力形式に対応していません。')
        }
        for (const [index, proposal] of batch.entries()) {
          const detected = highest(kind.data, index * 3, 3)
          if (detected.index === 0) continue
          const color = highest(family.data, index * 9, 9)
          const { number, color: name } = families[color.index]
          const stripeScore = 1 / (1 + Math.exp(-stripe.data[index]))
          const type = detected.index === 1 ? 'cue' as const :
            stripeScore >= .6 ? 'stripe' as const : stripeScore <= .4 ? 'solid' as const : 'unknown' as const
          const numbers = type === 'cue' || color.score < .55 ? [] :
            number === 8 || type === 'solid' ? [number] :
              type === 'stripe' ? [number + 8] : [number, number + 8]
          accepted.push({ x: proposal.x, y: proposal.y, score: detected.score, type, numbers,
            color: type === 'cue' ? '白' : color.score >= .55 ? name : undefined })
        }
      } finally {
        for (const output of Object.values(outputs)) output.dispose()
      }
    } finally {
      tensor.dispose()
    }
  }
  const cue = accepted.filter(ball => ball.type === 'cue').sort((a, b) => b.score - a.score)[0]
  return accepted.map(ball => ball.type === 'cue' && ball !== cue ? { ...ball, type: 'unknown' as const } : ball)
}
