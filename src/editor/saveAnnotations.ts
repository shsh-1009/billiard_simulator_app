import { cloth, tableSize } from '../shots'
import type { Ball } from './ball'

export function saveAnnotations(
  photo: string,
  diameterRatio: number,
  predictions: Ball[] | undefined,
  balls: Ball[],
) {
  const normalize = ({ id, x, y, type, number, detectedColor, suggestions, ocrSuggestions, identityReviewed }: Ball) => ({
    id,
    x: (x - cloth.left) / (cloth.right - cloth.left),
    y: (y - cloth.top) / (cloth.bottom - cloth.top),
    type,
    number,
    detectedColor,
    suggestions,
    ocrSuggestions,
    identityReviewed: identityReviewed ?? false,
  })
  const data = {
    image: photo,
    imageWidth: tableSize.width,
    imageHeight: tableSize.height,
    diameterRatio,
    predictions: predictions?.map(normalize),
    annotations: balls.map(normalize),
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `shot-finder-annotations-${Date.now()}.json`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
