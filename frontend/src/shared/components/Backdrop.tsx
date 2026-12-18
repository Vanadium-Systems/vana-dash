import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { MOMENT_LIGHT, momentAt } from '@/modules/overview/moment'
import { companyTimeZone } from '@/shared/lib/format'
import { motionLevel } from '@/shared/lib/motion'
import { cn } from '@/shared/lib/utils'

const VERTEX_SHADER = 'attribute vec2 p;void main(){gl_Position=vec4(p,0,1);}'
// Domain-warped noise in the three colours of the hour, transparent where there is no light, so
// the page colour of either theme stays underneath. It covers the whole height, evenly.
const FRAGMENT_SHADER = `precision highp float;
uniform vec2 r;uniform float t;uniform vec3 c1,c2,c3;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<3;i++){v+=a*n(p);p=p*2.02+vec2(1.7,9.2);a*=.5;}return v;}
void main(){
  vec2 uv=gl_FragCoord.xy/r;
  vec2 p=uv*vec2(r.x/r.y,1.)*1.6;
  float T=t*.025;
  vec2 q=vec2(fbm(p+T),fbm(p+vec2(5.2,1.3)-T));
  float f=fbm(p+2.2*q+vec2(T*1.5,-T));
  vec3 col=mix(c3,c2,smoothstep(.35,.75,f));
  col=mix(col,c1,smoothstep(.35,.7,f*q.x*1.6)*.4);
  float a=smoothstep(.2,.75,f)*.75;
  gl_FragColor=vec4(col*a,a);
}`
// A fifth of the resolution: the light has no detail to lose, and the GPU draws 25 times less.
const SCALE = 0.2
const FRAME_MS = 33

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

function onPaletteChange(callback: () => void) {
  const observer = new MutationObserver(callback)
  observer.observe(document.documentElement, { attributeFilter: ['data-palette', 'class', 'style'] })
  return () => observer.disconnect()
}

/** A palette other than Vanadium brings its own light (--c1..--c4 in palettes/*.css); null without one. */
function usePaletteLight(): string | null {
  return useSyncExternalStore(onPaletteChange, () => {
    const root = document.documentElement
    if (!root.dataset.palette) return null
    const style = getComputedStyle(root)
    return [1, 2, 3, 4].map((i) => style.getPropertyValue(`--c${i}`).trim()).join(' ')
  })
}

function useMoment() {
  const [moment, setMoment] = useState(() => momentAt(new Date(), companyTimeZone()))
  useEffect(() => {
    const timer = window.setInterval(() => setMoment(momentAt(new Date(), companyTimeZone())), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  return moment
}

/**
 * The light behind the page (DESIGN.md "The light"), in the colours of the Home window's hour.
 * `full` moves slowly; `quiet` is one still, dimmer frame for the work screens. On a touch
 * device, under reduced motion or without WebGL only the CSS gradient shows.
 */
export function Backdrop({ level, className }: { level: 'full' | 'quiet'; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [drawn, setDrawn] = useState(false)
  const moment = useMoment()
  const paletteLight = usePaletteLight()
  const [c1, c2, c3] = paletteLight ? (paletteLight.split(' ') as [string, string, string]) : MOMENT_LIGHT[moment]

  // On the root, so the resin everywhere (nav, popups, an incoming call) is lit by the same hour.
  useEffect(() => {
    const root = document.documentElement.style
    const hour = document.documentElement.dataset.palette ? null : MOMENT_LIGHT[moment]
    for (let i = 0; i < 4; i++) root.setProperty(`--c${i + 1}`, hour?.[i] ?? '')
  }, [moment, paletteLight])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true })
    if (!gl) return
    const program = gl.createProgram()
    if (!program) return
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX_SHADER], [gl.FRAGMENT_SHADER, FRAGMENT_SHADER]] as const) {
      const shader = gl.createShader(type)
      if (!shader) return
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return
    gl.useProgram(program)
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const position = gl.getAttribLocation(program, 'p')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
    const at = (name: string) => gl.getUniformLocation(program, name)
    gl.uniform3fv(at('c1'), rgb(c1))
    gl.uniform3fv(at('c2'), rgb(c2))
    gl.uniform3fv(at('c3'), rgb(c3))
    const size = at('r')
    const time = at('t')

    const draw = () => {
      gl.uniform1f(time, performance.now() / 1000 + 20)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    const resize = new ResizeObserver(() => {
      canvas.width = Math.max(1, Math.floor(canvas.clientWidth * SCALE))
      canvas.height = Math.max(1, Math.floor(canvas.clientHeight * SCALE))
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(size, canvas.width, canvas.height)
      draw()
      setDrawn(true)
    })
    resize.observe(canvas)

    let raf = 0
    let last = 0
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      // Read on every frame: the person's motion setting arrives after the first paint.
      if (now - last < FRAME_MS || motionLevel() !== 'full') return
      last = now
      draw()
    }
    // requestAnimationFrame already stops in a hidden tab.
    if (level === 'full') raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      resize.disconnect()
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    }
  }, [level, c1, c2, c3])

  return (
    <div
      aria-hidden="true"
      data-level={level}
      data-drawn={drawn || undefined}
      className={cn('backdrop-light fixed', className)}
    >
      <canvas ref={canvasRef} className="h-full w-full" />
    </div>
  )
}
