import Lenis from 'lenis'
import 'lenis/dist/lenis.css'
import { MathUtils, Vector3, WebGLRenderer } from 'three'
import { LookControls } from '../src/scene/LookControls'
import { direction, Panorama } from '../src/scene/Panorama'

const { damp, degToRad, lerp, smoothstep } = MathUtils

const explain = {
  flat: 'A normal 360 photo. You can look around, but scrolling cannot take you closer. Everything stays on one flat ball.',
  depth: 'The same photo, but every point sits at its real distance. Scroll, and near things move more than far things.',
}
type Mode = keyof typeof explain

const canvas = document.querySelector<HTMLCanvasElement>('#view')!
const explainText = document.querySelector<HTMLElement>('#explain')!
const progressBar = document.querySelector<HTMLElement>('#progress')!
const depthSwitch = document.querySelector<HTMLInputElement>('#show-depth')!
const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-mode]')]

const renderer = new WebGLRenderer({ canvas, antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))

const small = Math.min(screen.width, screen.height) < 700 || renderer.capabilities.maxTextureSize < 8192
const size = small ? '4k' : '8k'
const detail = small ? 512 : 1024

const [street, cafe] = await Promise.all([
  Panorama.load(renderer, {
    photo: `/scene/street-${size}.webp`,
    depth: '/scene/street-depth.png',
    exposure: 0.62,
    tint: [0.98, 0.88, 1],
    contrast: 1.6,
    whiteAt: 3,
    detail,
  }),
  Panorama.load(renderer, {
    photo: `/scene/cafe-${size}.webp`,
    depth: '/scene/cafe-depth.png',
    exposure: 1.05,
    tint: [1.2, 0.94, 0.66],
    contrast: 1.4,
    whiteAt: 1.6,
    detail,
  }),
])

const look = new LookControls(canvas)
const lenis = new Lenis()
let mode: Mode = 'depth'
let depth = 1
let showDepth = 0

function setMode(next: Mode) {
  mode = next
  explainText.textContent = explain[next]
  for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.mode === next))
  look.reset()
}
for (const button of buttons) button.addEventListener('click', () => setMode(button.dataset.mode as Mode))
setMode(mode)

// Where the camera stands. Meters from the place where the photo was taken.
const STREET_VIEW = degToRad(84)
const streetForward = direction(STREET_VIEW, 0)
const cafeForward = direction(degToRad(217), 0)
const place = new Vector3()

function aimStreet(progress: number) {
  const walk = smoothstep(progress, 0, 0.55)
  place.copy(streetForward).multiplyScalar(lerp(-1.5, 3.6, walk))
  street.aim(place, STREET_VIEW + look.yaw, lerp(0.1, 0.02, walk) + look.pitch)
}

function aimCafe(progress: number) {
  const walk = smoothstep(progress, 0.5, 1)
  place.copy(cafeForward).multiplyScalar(lerp(-0.7, 1.4, walk))
  cafe.aim(place, degToRad(lerp(196, 222, walk)) + look.yaw, -0.04 + look.pitch)
}

function resize() {
  renderer.setSize(innerWidth, innerHeight, false)
  street.resize(innerWidth / innerHeight)
  cafe.resize(innerWidth / innerHeight)
}
addEventListener('resize', resize)
resize()

let before = performance.now()
renderer.setAnimationLoop((now: number) => {
  const seconds = Math.min(0.1, (now - before) / 1000)
  before = now
  look.update(seconds)

  depth = damp(depth, mode === 'flat' ? 0 : 1, 6, seconds)
  showDepth = damp(showDepth, depthSwitch.checked ? 1 : 0, 8, seconds)

  const progress = lenis.progress
  progressBar.style.transform = `scaleX(${progress})`

  const view = progress > 0.55 ? cafe : street
  view.depth = depth
  view.showDepth = showDepth
  if (view === cafe) aimCafe(progress)
  else aimStreet(progress)
  renderer.render(view.scene, view.camera)
})
document.body.classList.add('is-ready')
