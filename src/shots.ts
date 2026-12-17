export type Point = { x: number; y: number }
type Ball = Point & { id: number; type: string }

export const tableSize = { width: 720, height: 360 }
export const cloth = { left: 24, right: 696, top: 12, bottom: 348 }
export const pockets = [
  { x: cloth.left, y: cloth.top, name: '左上' },
  { x: 360, y: cloth.top, name: '上中央' },
  { x: cloth.right, y: cloth.top, name: '右上' },
  { x: cloth.left, y: cloth.bottom, name: '左下' },
  { x: 360, y: cloth.bottom, name: '下中央' },
  { x: cloth.right, y: cloth.bottom, name: '右下' },
]

type Rail = { axis: 'x' | 'y'; position: number; pockets: Point[] }
export type Shot = {
  id: string
  targetId: number
  pocket: typeof pockets[number]
  cuePath: Point[]
  objectPath: Point[]
  cut: number
  score: number
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

function segmentDistance(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lengthSquared = dx * dx + dy * dy
  if (!lengthSquared) return distance(p, a)
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared))
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
}

function bankPoint(start: Point, pocket: Point, rail: Rail, radius: number) {
  if (rail.pockets.includes(pocket)) return
  const axis = rail.axis
  const reflected = 2 * rail.position - pocket[axis]
  const t = (rail.position - start[axis]) / (reflected - start[axis])
  if (!(t > 0 && t < 1)) return
  const point = { x: start.x + t * (pocket.x - start.x), y: start.y + t * (pocket.y - start.y) }
  point[axis] = rail.position
  if (point.x < cloth.left + radius || point.x > cloth.right - radius ||
      point.y < cloth.top + radius || point.y > cloth.bottom - radius) return
  if (rail.pockets.some(opening => distance(point, opening) < radius * 3)) return
  return point
}

export function findShots(balls: Ball[], radius: number, includeBanks: boolean): Shot[] {
  const cues = balls.filter(ball => ball.type === 'cue')
  if (cues.length !== 1 || radius <= 0) return []
  const [cue] = cues
  const diameter = radius * 2
  const rails: Rail[] = [
    { axis: 'x', position: cloth.left + radius, pockets: [pockets[0], pockets[3]] },
    { axis: 'x', position: cloth.right - radius, pockets: [pockets[2], pockets[5]] },
    { axis: 'y', position: cloth.top + radius, pockets: pockets.slice(0, 3) },
    { axis: 'y', position: cloth.bottom - radius, pockets: pockets.slice(3) },
  ]
  const shots: Shot[] = []

  for (const target of balls) {
    if (target.id === cue.id) continue
    const blockers = balls.filter(ball => ball.id !== cue.id && ball.id !== target.id)
    const clear = (a: Point, b: Point) => blockers.every(ball => segmentDistance(ball, a, b) >= diameter)
    for (const [index, pocket] of pockets.entries()) {
      const paths = [[target, pocket] as Point[]]
      if (includeBanks) {
        for (const rail of rails) {
          const bounce = bankPoint(target, pocket, rail, radius)
          if (bounce) paths.push([target, bounce, pocket])
        }
      }
      for (const [pathIndex, objectPath] of paths.entries()) {
        const first = objectPath[1]
        const length = distance(target, first)
        if (length < diameter) continue
        const dx = (first.x - target.x) / length
        const dy = (first.y - target.y) / length
        const contact = { x: target.x - dx * diameter, y: target.y - dy * diameter }
        if (contact.x < cloth.left + radius || contact.x > cloth.right - radius ||
            contact.y < cloth.top + radius || contact.y > cloth.bottom - radius) continue
        const cueLength = distance(cue, contact)
        if (cueLength < radius || distance(cue, target) < diameter) continue
        const alignment = ((contact.x - cue.x) * dx + (contact.y - cue.y) * dy) / cueLength
        if (alignment < .25 || !clear(cue, contact)) continue
        if (!objectPath.slice(1).every((end, i) => clear(objectPath[i], end))) continue
        const cut = Math.acos(Math.min(1, alignment)) * 180 / Math.PI
        const travel = cueLength + objectPath.slice(1).reduce((sum, end, i) => sum + distance(objectPath[i], end), 0)
        shots.push({
          id: `${target.id}-${index}-${pathIndex}`, targetId: target.id, pocket,
          cuePath: [cue, contact], objectPath, cut,
          score: travel + cut * 6 + (pathIndex ? 400 : 0),
        })
      }
    }
  }
  return shots.sort((a, b) => a.score - b.score)
}
