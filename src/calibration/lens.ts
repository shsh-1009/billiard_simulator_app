import type { Point } from '../shots'

export function distortPoint(point: Point, strength: number, aspect: number): Point {
  const x = (point.x - .5) * aspect
  const y = point.y - .5
  const radiusSquared = (x * x + y * y) / ((aspect * aspect + 1) / 4)
  const scale = 1 + strength * radiusSquared
  return { x: .5 + (point.x - .5) * scale, y: .5 + y * scale }
}

export function undistortPoint(point: Point, strength: number, aspect: number): Point {
  if (strength === 0) return point
  let estimate = point
  for (let i = 0; i < 16; i++) {
    const projected = distortPoint(estimate, strength, aspect)
    estimate = { x: estimate.x + point.x - projected.x, y: estimate.y + point.y - projected.y }
  }
  return estimate
}
