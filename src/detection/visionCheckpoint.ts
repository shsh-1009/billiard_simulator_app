import type { VisionSuggestion } from './visionResult'

const resultsKey = 'shot-finder:vision-results-v1'
const interruptedKey = 'shot-finder:vision-running'

export function loadVisionCheckpoint(): Record<string, VisionSuggestion> {
  try {
    return JSON.parse(localStorage.getItem(resultsKey) || '{}') ?? {}
  } catch {
    return {}
  }
}

export function saveVisionCheckpoint(results: Record<string, VisionSuggestion>) {
  try {
    localStorage.setItem(resultsKey, JSON.stringify(Object.fromEntries(Object.entries(results).slice(-64))))
  } catch {
    // The current run can continue when persistent storage is unavailable.
  }
}

export async function cropFingerprint(crop: Blob) {
  const digest = await crypto.subtle.digest('SHA-256', await crop.arrayBuffer())
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('')
}

export function markVisionRunning(running: boolean) {
  try {
    if (running) localStorage.setItem(interruptedKey, '1')
    else localStorage.removeItem(interruptedKey)
  } catch {
    // Storage can be unavailable inside a private browsing session.
  }
}

export function wasVisionInterrupted() {
  try {
    return localStorage.getItem(interruptedKey) === '1'
  } catch {
    return false
  }
}
