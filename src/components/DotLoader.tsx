'use client'

import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

// Small dots flow between a circle, the app's workflow mark, a star and a square.
// Shapes live in a 120×120 box centred on 0,0 and are scaled to the loader's size.
type Point = [number, number]
const N = 40
const TAU = Math.PI * 2
const HOLD_MS = 1800

function along(vertices: Point[], count: number): Point[] {
  const sides = vertices.map((p, i) => { const q = vertices[(i + 1) % vertices.length]; return [p, q, Math.hypot(q[0] - p[0], q[1] - p[1])] as const })
  const total = sides.reduce((sum, side) => sum + side[2], 0)
  return Array.from({ length: count }, (_, i) => {
    let d = (i / count) * total
    for (const [p, q, length] of sides) {
      if (d <= length) return [p[0] + (q[0] - p[0]) * (d / length), p[1] + (q[1] - p[1]) * (d / length)] as Point
      d -= length
    }
    return vertices[0]
  })
}

const SHAPES: Point[][] = [
  Array.from({ length: N }, (_, i) => [Math.cos((i / N) * TAU) * 36, Math.sin((i / N) * TAU) * 36]),
  // The workflow mark from the sidebar and favicon: two squares and their connector.
  [...along([[-30, -30], [-6, -30], [-6, -6], [-30, -6]], 15), ...along([[6, 6], [30, 6], [30, 30], [6, 30]], 15),
    ...Array.from({ length: N - 30 }, (_, i): Point => { const f = i / (N - 31); return f < 0.5 ? [-18, -6 + f * 32] : [-18 + (f - 0.5) * 48, 10 + (f - 0.5) * 16] })],
  along(Array.from({ length: 10 }, (_, i): Point => { const a = (i / 10) * TAU - Math.PI / 2, r = i % 2 ? 15 : 38; return [Math.cos(a) * r, Math.sin(a) * r] }), N),
  along([[-32, -32], [32, -32], [32, 32], [-32, 32]], N),
]

export default function DotLoader({ size = 56, label, layout = 'stack', className }: {
  size?: number
  /** Visible text; without it the loader is decorative and the caller announces the status. */
  label?: string
  layout?: 'stack' | 'inline'
  className?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    const ratio = window.devicePixelRatio || 1
    canvas.width = size * ratio
    canvas.height = size * ratio
    context.scale(ratio, ratio)
    context.fillStyle = getComputedStyle(canvas).color
    const scale = size / 120, radius = Math.max(1, size / 44)
    const points = SHAPES[0].map(([x, y]): Point => [x, y])
    const draw = (time: number) => {
      const target = SHAPES[Math.floor(time / HOLD_MS) % SHAPES.length]
      context.clearRect(0, 0, size, size)
      points.forEach((point, i) => {
        point[0] += (target[i][0] - point[0]) * 0.09
        point[1] += (target[i][1] - point[1]) * 0.09
        const wobble = Math.sin(time / 333 + i) * 0.6
        context.globalAlpha = 0.55 + 0.45 * Math.sin(time / 250 + i * 0.4)
        context.beginPath()
        context.arc(size / 2 + (point[0] + wobble) * scale, size / 2 + (point[1] - wobble) * scale, radius, 0, TAU)
        context.fill()
      })
    }
    // Reduced motion: one still frame of the workflow mark.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      SHAPES[1].forEach((p, i) => { points[i] = [p[0], p[1]] })
      context.clearRect(0, 0, size, size)
      context.globalAlpha = 1
      points.forEach(([x, y]) => { context.beginPath(); context.arc(size / 2 + x * scale, size / 2 + y * scale, radius, 0, TAU); context.fill() })
      return
    }
    let frame = requestAnimationFrame(function loop(time) { draw(time); frame = requestAnimationFrame(loop) })
    return () => cancelAnimationFrame(frame)
  }, [size])

  return (
    <span role={label ? 'status' : undefined} className={cn('inline-flex items-center text-blue-600', layout === 'stack' ? 'flex-col gap-3' : 'gap-2.5', className)}>
      <canvas ref={canvasRef} aria-hidden="true" style={{ width: size, height: size }} />
      {label && <span className="text-sm text-gray-500">{label}</span>}
    </span>
  )
}
