import moduleUrl from './homography.wasm?url'
import type { Point } from '../shots'

type HomographyExports = WebAssembly.Exports & {
  set_point(index: number, x: number, y: number, u: number, v: number): void
  solve(): number
  coefficient(index: number): number
}

let runtime: Promise<HomographyExports> | undefined

export async function solveHomography(from: Point[], to: Point[]) {
  runtime ??= fetch(moduleUrl).then(async response => {
    if (!response.ok) throw new Error('Could not load perspective correction')
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer())
    return instance.exports as HomographyExports
  }).catch(error => {
    runtime = undefined
    throw error
  })

  const wasm = await runtime
  for (let index = 0; index < 4; index++) {
    const { x, y } = from[index]
    wasm.set_point(index, x, y, to[index].x, to[index].y)
  }
  if (!wasm.solve()) throw new Error('Invalid table corners')
  return [...Array.from({ length: 8 }, (_, index) => wasm.coefficient(index)), 1]
}

export function projectPoint(matrix: number[], { x, y }: Point): Point {
  const d = matrix[6] * x + matrix[7] * y + 1
  return { x: (matrix[0] * x + matrix[1] * y + matrix[2]) / d,
    y: (matrix[3] * x + matrix[4] * y + matrix[5]) / d }
}
