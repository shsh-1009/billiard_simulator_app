export type VisionSuggestion = { type: 'solid' | 'stripe' | 'cue' | 'unknown'; number?: number }

export type VisionMessage =
  | { status: 'loading' | 'analyzing' }
  | { status: 'result'; suggestion: VisionSuggestion }
  | { status: 'error'; message: string }

export function parseVisionSuggestion(text: string): VisionSuggestion {
  const match = /^(solid|stripe|cue|unknown)\s*[,;:]?\s*(1[0-5]|[1-9]|unknown)?[.!]?$/i.exec(text.trim())
  if (!match) return { type: 'unknown' }
  const type = match[1].toLowerCase() as VisionSuggestion['type']
  const number = Number(match[2])
  if (type === 'solid' && number >= 1 && number <= 8 ||
      type === 'stripe' && number >= 9 && number <= 15) return { type, number }
  return { type }
}
