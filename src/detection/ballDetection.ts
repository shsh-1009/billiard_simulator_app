const directions = Array.from({ length: 8 }, (_, index) => {
  const angle = index * Math.PI / 4
  return { x: Math.cos(angle), y: Math.sin(angle) }
})

type Candidate = { x: number; y: number; radius: number; score: number; whiteScore: number }

export function detectBalls(pixels: Uint8ClampedArray, width: number, height: number, forModel = false) {
  const candidates: Candidate[] = []
  for (const radius of [3, 4, 6, 8]) {
    const margin = radius + 2
    const samples = directions.map(({ x, y }) => ({
      inner: Math.round(x * radius * .65) + Math.round(y * radius * .65) * width,
      outer: Math.round(x * (radius + 2)) + Math.round(y * (radius + 2)) * width,
    }))
    for (let y = margin; y < height - margin; y += 2) {
      for (let x = margin; x < width - margin; x += 2) {
        const nearShortRail = Math.min(x, width - x) < width * .10
        const nearLongRail = Math.min(y, height - y) < height * .12
        const nearSidePocket = Math.abs(x - width / 2) < width * .035
        if (nearLongRail && (nearShortRail || nearSidePocket)) continue

        const center = y * width + x
        const edges = samples.map(({ inner, outer }) => {
          const a = 4 * (center + inner)
          const b = 4 * (center + outer)
          return (Math.abs(pixels[a] - pixels[b]) + Math.abs(pixels[a + 1] - pixels[b + 1]) +
            Math.abs(pixels[a + 2] - pixels[b + 2])) / 3
        }).sort((a, b) => a - b)
        const score = (edges[2] + edges[4] * .35) * Math.sqrt(radius)

        const white = [0, ...samples.map(({ inner }) => inner)].every(offset => {
          const i = 4 * (center + offset)
          const min = Math.min(pixels[i], pixels[i + 1], pixels[i + 2])
          const max = Math.max(pixels[i], pixels[i + 1], pixels[i + 2])
          return min > 205 && max - min < 33
        })
        if (edges[2] >= (white ? 8 : forModel ? 14 : 19)) candidates.push({ x, y, radius, score, whiteScore: white ? edges[2] - edges[7] * .35 : -Infinity })
      }
    }
  }

  const cue = candidates.filter(ball => ball.whiteScore > 0 && ball.radius >= 4)
    .sort((a, b) => b.whiteScore - a.whiteScore)[0]
  const selected: Candidate[] = cue ? [cue] : []
  for (const candidate of candidates.sort((a, b) => b.score - a.score)) {
    if (selected.some(ball => Math.hypot(ball.x - candidate.x, ball.y - candidate.y) <
      Math.max(forModel ? 7 : 16, (ball.radius + candidate.radius) * (forModel ? .65 : 1)))) continue
    selected.push(candidate)
    if (selected.length === (forModel ? 48 : 16)) break
  }

  return selected.map(ball => ({ x: ball.x / width, y: ball.y / height, radius: ball.radius / width, cue: ball === cue }))
}

export function refineBallCenters(image: ImageData, balls: ReturnType<typeof detectBalls>, estimateRadius = false) {
  const { data, width, height } = image
  return balls.map(ball => {
    const centerX = Math.round(ball.x * width)
    const centerY = Math.round(ball.y * height)
    const radius = ball.radius * width
    const range = Math.round(radius * .55)
    let best = { x: centerX, y: centerY, radius, score: -Infinity }
    for (let y = centerY - range; y <= centerY + range; y += 2) {
      for (let x = centerX - range; x <= centerX + range; x += 2) {
        for (const scale of [.75, 1, 1.25]) {
          const outer = radius * scale * 1.2
          if (x < outer || x >= width - outer - 1 || y < outer || y >= height - outer - 1) continue
          const edges = directions.map(direction => {
            const inner = outer * .57
            const a = 4 * (Math.round(y + direction.y * inner) * width + Math.round(x + direction.x * inner))
            const b = 4 * (Math.round(y + direction.y * outer) * width + Math.round(x + direction.x * outer))
            return (Math.abs(data[a] - data[b]) + Math.abs(data[a + 1] - data[b + 1]) +
              Math.abs(data[a + 2] - data[b + 2])) / 3
          }).sort((a, b) => a - b)
          const score = edges[2] + edges[4] * .35 - Math.hypot(x - centerX, y - centerY) * 1.3
          if (score > best.score) best = { x, y, radius: radius * scale, score }
        }
      }
    }
    return { ...ball, x: best.x / width, y: best.y / height, radius: estimateRadius ? best.radius / width : ball.radius }
  })
}

export type BallType = 'cue' | 'solid' | 'stripe' | 'unknown'

export function identifyBalls(image: ImageData, balls: ReturnType<typeof detectBalls>) {
  const { width, height, data } = image
  return refineBallCenters(image, balls).map(ball => {
    if (ball.cue) return { ...ball, type: 'cue' as BallType, numbers: [] as number[] }

    const votes = Array<number>(8).fill(0)
    const whiteSectors = Array<number>(8).fill(0)
    let samples = 0
    let black = 0
    let white = 0
    const radius = ball.radius * width
    for (const fraction of [.28, .49, .71]) {
      for (let i = 0; i < 32; i++) {
        const angle = i * Math.PI / 16
        const x = Math.round(ball.x * width + Math.cos(angle) * radius * fraction)
        const y = Math.round(ball.y * height + Math.sin(angle) * radius * fraction)
        if (x < 0 || x >= width || y < 0 || y >= height) continue
        const offset = 4 * (y * width + x)
        const r = data[offset], g = data[offset + 1], b = data[offset + 2]
        const high = Math.max(r, g, b), low = Math.min(r, g, b)
        const chroma = high - low
        samples++
        if (high < 74 && chroma < 30) black++
        if (low > 187 && chroma < 29) {
          white++
          if (fraction > .28) whiteSectors[Math.floor(i / 4)]++
        }
        if (chroma < 42 || chroma / high < .32) continue
        const hue = (360 + 60 * (high === r ? (g - b) / chroma :
          high === g ? 2 + (b - r) / chroma : 4 + (r - g) / chroma)) % 360
        if (hue >= 345 || hue < 14) votes[high < 150 ? 7 : 3]++
        else if (hue < 37) votes[5]++
        else if (hue < 67) votes[1]++
        else if (hue < 160) votes[6]++
        else if (hue >= 195 && hue < 250) votes[2]++
        else if (hue >= 250 && hue < 320) votes[4]++
      }
    }

    if (samples && black / samples >= .72) {
      return { ...ball, type: 'solid' as BallType, numbers: [8] }
    }
    const [, ...colors] = votes
    const ranked = colors.map((count, index) => ({ count, number: index + 1 }))
      .sort((a, b) => b.count - a.count)
    const [first, second] = ranked
    if (!samples || first.count / samples < .27 || first.count < second.count * 1.5) {
      return { ...ball, type: 'unknown' as BallType, numbers: [] as number[] }
    }

    const oppositeWhite = whiteSectors.some((count, index) =>
      count >= 3 && whiteSectors[(index + 4) % 8] >= 3)
    const type: BallType = oppositeWhite && white / samples >= .23 ? 'stripe' :
      white / samples < .09 && first.count / samples >= .7 ? 'solid' : 'unknown'
    const numbers = type === 'solid' ? [first.number] :
      type === 'stripe' ? [first.number + 8] : [first.number, first.number + 8]
    return { ...ball, type, numbers }
  })
}
