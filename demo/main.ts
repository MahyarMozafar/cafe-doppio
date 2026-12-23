import Lenis from 'lenis'
import 'lenis/dist/lenis.css'
import { MathUtils, Vector3, WebGLRenderer } from 'three'
import { LookControls } from '../src/scene/LookControls'
import { Panorama } from '../src/scene/Panorama'

const canvas = document.querySelector<HTMLCanvasElement>('#view')!
const renderer = new WebGLRenderer({ canvas, antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))

const small = Math.min(screen.width, screen.height) < 700 || renderer.capabilities.maxTextureSize < 8192
const size = small ? '4k' : '8k'

const [street, cafe] = await Promise.all([
  Panorama.load(renderer, { photo: `/scene/street-${size}.webp`, exposure: 0.85, tint: [1, 0.97, 0.95] }),
  Panorama.load(renderer, { photo: `/scene/cafe-${size}.webp`, exposure: 0.8, tint: [1.16, 0.98, 0.76] }),
])

const look = new LookControls(canvas)
const lenis = new Lenis()
const center = new Vector3()

function resize() {
  renderer.setSize(innerWidth, innerHeight, false)
  street.resize(innerWidth / innerHeight)
  cafe.resize(innerWidth / innerHeight)
}
addEventListener('resize', resize)
resize()

let before = performance.now()
renderer.setAnimationLoop((now: number) => {
  look.update(Math.min(0.1, (now - before) / 1000))
  before = now
  const inside = lenis.progress > 0.55
  const view = inside ? cafe : street
  view.aim(center, MathUtils.degToRad(inside ? 205 : 84) + look.yaw, look.pitch)
  renderer.render(view.scene, view.camera)
})
document.body.classList.add('is-ready')
