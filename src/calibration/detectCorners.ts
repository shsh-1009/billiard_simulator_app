import type { Point } from '../shots'

type Line = { nx: number; ny: number; rho: number; votes: number }

function intersection(a: Line, b: Line): Point | undefined {
  const determinant = a.nx * b.ny - a.ny * b.nx
  if (Math.abs(determinant) < .19) return
  return {
    x: (a.rho * b.ny - a.ny * b.rho) / determinant,
    y: (a.nx * b.rho - a.rho * b.nx) / determinant,
  }
}

export function detectTableCorners({ data, width, height }: ImageData): Point[] | undefined {
  const angles = Array.from({ length: 180 }, (_, angle) => {
    const radians = angle * Math.PI / 180
    return { nx: Math.cos(radians), ny: Math.sin(radians) }
  })
  const diagonal = Math.ceil(Math.hypot(width, height))
  const stride = diagonal * 2 + 1
  const votes = new Float32Array(180 * stride)
  const luminance = new Float32Array(width * height)
  for (let i = 0; i < luminance.length; i++) {
    luminance[i] = .299 * data[4 * i] + .587 * data[4 * i + 1] + .114 * data[4 * i + 2]
  }

  const edges = new Uint8Array(width * height)
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const i = y * width + x
      const dx = luminance[i + 2] - luminance[i - 2]
      const dy = luminance[i + width * 2] - luminance[i - width * 2]
      const strength = Math.hypot(dx, dy)
      if (strength < 24) continue
      edges[i] = 1
      const normal = Math.round(Math.atan2(dy, dx) * 180 / Math.PI)
      for (let delta = -8; delta <= 8; delta++) {
        const angle = (normal + delta + 360) % 180
        const { nx, ny } = angles[angle]
        const rho = Math.round(nx * x + ny * y)
        votes[angle * stride + rho + diagonal] += Math.min(strength, 100) / 100
      }
    }
  }

  const peaks: Line[] = []
  for (let angle = 0; angle < 180; angle++) {
    for (let offset = 1; offset < stride - 1; offset++) {
      const i = angle * stride + offset
      const count = votes[i]
      if (count < Math.min(width, height) * .065 || count < votes[i - 1] || count < votes[i + 1]) continue
      peaks.push({ ...angles[angle], rho: offset - diagonal, votes: count })
    }
  }

  const center = { x: width / 2, y: height / 2 }
  const lines: Line[] = []
  for (const peak of peaks.sort((a, b) => b.votes - a.votes)) {
    const signedDistance = peak.rho - peak.nx * center.x - peak.ny * center.y
    if (Math.abs(signedDistance) < Math.min(width, height) * .10) continue
    const line = signedDistance < 0 ? { ...peak, nx: -peak.nx, ny: -peak.ny, rho: -peak.rho } : peak
    if (lines.some(other => line.nx * other.nx + line.ny * other.ny > .993 &&
        Math.abs((line.rho - line.nx * center.x - line.ny * center.y) -
          (other.rho - other.nx * center.x - other.ny * center.y)) < 8)) continue
    lines.push(line)
    if (lines.length === 24) break
  }
  lines.sort((a, b) => Math.atan2(a.ny, a.nx) - Math.atan2(b.ny, b.nx))

  function edgeCoverage(start: Point, end: Point) {
    let supported = 0
    for (let i = 2; i < 30; i++) {
      const x = Math.round(start.x + (end.x - start.x) * i / 32)
      const y = Math.round(start.y + (end.y - start.y) * i / 32)
      let hit = false
      for (let dy = -2; dy <= 2 && !hit; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height &&
              edges[(y + dy) * width + x + dx]) {
            hit = true
            break
          }
        }
      }
      if (hit) supported++
    }
    return supported / 28
  }

  let best: Point[] | undefined
  let bestScore = 0
  for (let a = 0; a < lines.length - 3; a++) {
    for (let b = a + 1; b < lines.length - 2; b++) {
      for (let c = b + 1; c < lines.length - 1; c++) {
        for (let d = c + 1; d < lines.length; d++) {
          const sides = [lines[a], lines[b], lines[c], lines[d]]
          const corners = sides.map((side, i) => intersection(side, sides[(i + 1) % 4]))
          if (!corners.every((p): p is Point => Boolean(p &&
              p.x >= -.05 * width && p.x <= 1.05 * width &&
              p.y >= -.05 * height && p.y <= 1.05 * height &&
              sides.every(side => side.nx * p.x + side.ny * p.y <= side.rho + 1)))) continue
          const area = Math.abs(corners.reduce((sum, p, i) => {
            const next = corners[(i + 1) % 4]
            return sum + p.x * next.y - p.y * next.x
          }, 0)) / (2 * width * height)
          if (area < .19 || area > .95) continue
          const coverage = corners.map((p, i) => edgeCoverage(p, corners[(i + 1) % 4]))
          if (coverage.some(value => value < .42)) continue
          const clipped = corners.reduce((sum, point) =>
            sum + Math.max(0, -point.x, point.x - width) / width +
              Math.max(0, -point.y, point.y - height) / height, 0)
          const score = coverage.reduce((sum, value) => sum + value, 0) * (.85 + .15 * Math.sqrt(area)) -
            clipped * 8
          if (score > bestScore) {
            best = corners
            bestScore = score
          }
        }
      }
    }
  }

  if (!best) return
  const frame = best
  const edgeLengths = frame.map((p, i) => {
    const next = frame[(i + 1) % 4]
    return Math.hypot(p.x - next.x, p.y - next.y)
  })
  const firstLongEdge = edgeLengths[0] + edgeLengths[2] >= edgeLengths[1] + edgeLengths[3] ? 0 : 1
  const first = best[firstLongEdge].y + best[firstLongEdge + 1].y <=
    best[firstLongEdge + 2].y + best[(firstLongEdge + 3) % 4].y ? firstLongEdge : firstLongEdge + 2
  return Array.from({ length: 4 }, (_, i) => {
    const p = best[(first + i) % 4]
    return { x: Math.max(0, Math.min(1, p.x / width)), y: Math.max(0, Math.min(1, p.y / height)) }
  })
}
