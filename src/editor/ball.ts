import type { BallType } from '../detection/ballDetection'

export type Ball = {
  id: number
  x: number
  y: number
  type: BallType
  number?: number
  detectedColor?: string
  suggestions?: number[]
  ocrSuggestions?: number[]
  identityReviewed?: boolean
}
