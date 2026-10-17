import { cn } from '@/lib/utils'

// Small dots flow between a circle, the app's workflow mark, a star and a square.
// Pure CSS transform/opacity animations: the browser runs them off the main thread,
// so the loader keeps moving while a heavy page renders, and it needs no JavaScript.
// Shapes live in a 120×120 box centred on 0,0; the box is scaled to the loader's size.
type Point = [number, number]
const N = 40
const TAU = Math.PI * 2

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

const at = ([x, y]: Point) => `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`
// Each shape holds for 18% of the cycle, then the dots travel to the next one.
const CSS = SHAPES[0].map((_, i) => `@keyframes dot-loader-${i}{${SHAPES.map((shape, k) => `${k * 25}%,${k * 25 + 18}%{transform:${at(shape[i])}}`).join('')}100%{transform:${at(SHAPES[0][i])}}}`).join('')
  + '@keyframes dot-loader-blink{from{opacity:.35}to{opacity:1}}'
  + '.dot-loader-dot{position:absolute;left:60px;top:60px;border-radius:50%;background:currentColor;animation-duration:7.2s,1.4s;animation-iteration-count:infinite;animation-timing-function:cubic-bezier(.65,0,.35,1),ease-in-out;animation-direction:normal,alternate}'
  + '@media (prefers-reduced-motion:reduce){.dot-loader-dot{animation:none!important}}'

export default function DotLoader({ size = 56, label, layout = 'stack', className }: {
  size?: number
  /** Visible text; without it the loader is decorative and the caller announces the status. */
  label?: string
  layout?: 'stack' | 'inline'
  className?: string
}) {
  // Dots are about size/22 wide, never under 2px on screen.
  const dot = Math.max(120 / 22, (2 * 120) / size)
  return (
    <span role={label ? 'status' : undefined} className={cn('inline-flex items-center text-blue-600', layout === 'stack' ? 'flex-col gap-3' : 'gap-2.5', className)}>
      <style href="dot-loader" precedence="default">{CSS}</style>
      <span aria-hidden="true" className="relative block shrink-0 overflow-hidden" style={{ width: size, height: size }}>
        <span className="absolute left-0 top-0 block" style={{ width: 120, height: 120, transform: `scale(${size / 120})`, transformOrigin: '0 0' }}>
          {SHAPES[1].map((still, i) => (
            <i
              key={i}
              className="dot-loader-dot"
              // With reduced motion the dots rest on the workflow mark.
              style={{ width: dot, height: dot, margin: -dot / 2, transform: at(still), animationName: `dot-loader-${i}, dot-loader-blink`, animationDelay: `0s, ${(-i * 0.07).toFixed(2)}s` }}
            />
          ))}
        </span>
      </span>
      {label && <span className="text-sm text-gray-500">{label}</span>}
    </span>
  )
}
