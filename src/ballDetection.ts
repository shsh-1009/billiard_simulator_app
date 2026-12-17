const directions = Array.from({ length: 8 }, (_, index) => {
  const angle = index * Math.PI / 4
  return { x: Math.cos(angle), y: Math.sin(angle) }
})

type Candidate = { x: number; y: number; radius: number; score: number; whiteScore: number }

export function detectBalls(pixels: Uint8ClampedArray, width: number, height: number) {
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
        if (edges[2] >= (white ? 8 : 19)) candidates.push({ x, y, radius, score, whiteScore: white ? edges[2] - edges[7] * .35 : -Infinity })
      }
    }
  }

  const cue = candidates.filter(ball => ball.whiteScore > 0 && ball.radius >= 4)
    .sort((a, b) => b.whiteScore - a.whiteScore)[0]
  const selected: Candidate[] = cue ? [cue] : []
  for (const candidate of candidates.sort((a, b) => b.score - a.score)) {
    if (selected.some(ball => Math.hypot(ball.x - candidate.x, ball.y - candidate.y) <
      Math.max(16, ball.radius + candidate.radius))) continue
    selected.push(candidate)
    if (selected.length === 16) break
  }

  return selected.map(ball => ({ x: ball.x / width, y: ball.y / height, radius: ball.radius / width, cue: ball === cue }))
}

export function refineBallCenters(image: ImageData, balls: ReturnType<typeof detectBalls>) {
  const { data, width, height } = image
  return balls.map(ball => {
    const centerX = Math.round(ball.x * width)
    const centerY = Math.round(ball.y * height)
    const radius = ball.radius * width
    const range = Math.round(radius * .55)
    let best = { x: centerX, y: centerY, score: -Infinity }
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
          if (score > best.score) best = { x, y, score }
        }
      }
    }
    return { ...ball, x: best.x / width, y: best.y / height }
  })
}
