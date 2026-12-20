import { cloth, pockets, type Point } from '../shots'

export function isPlayableDetection(point: Point, radius: number, confidence = .5) {
  const cushionDistance = Math.min(
    point.x - cloth.left, cloth.right - point.x,
    point.y - cloth.top, cloth.bottom - point.y,
  )
  if (!(cushionDistance >= 0)) return false

  // A ball can hang near the mouth. Keep centers farther inside the cloth,
  // and use a wider exclusion only for lower-confidence detections at the rail.
  if (cushionDistance >= radius * 1.35) return true
  const openingRadius = radius * (confidence >= .7 ? 1.5 : 2.5)
  return pockets.every(pocket => Math.hypot(point.x - pocket.x, point.y - pocket.y) >= openingRadius)
}
