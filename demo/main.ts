import Lenis from 'lenis'
import 'lenis/dist/lenis.css'
import { ACESFilmicToneMapping, MathUtils, NoToneMapping, Vector3, WebGLRenderer } from 'three'
import { LookControls } from '../src/scene/LookControls'
import { direction, Panorama } from '../src/scene/Panorama'
import { Rain } from '../src/scene/Rain'
import { RainGlass } from '../src/scene/RainGlass'
import { Room } from './Room'

const { damp, degToRad, lerp, smoothstep } = MathUtils

const explain = {
  flat: 'A normal 360 photo. You can look around, but scrolling cannot take you closer. Everything stays on one flat ball.',
  depth: 'The same photo, but every point sits at its real distance. Scroll, and near things move more than far things.',
  room: 'A simple room made with code, with no photos. You can really walk through the door. This is a quick version. A finished one would look better, but still not like a photo.',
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

const rain = new Rain({ drops: small ? 900 : 2200, box: [16, 9, 16], color: '#b9c8e6' })
street.scene.add(rain)
const glass = new RainGlass()

renderer.shadowMap.enabled = true
const room = new Room(renderer, small ? 700 : 1600)

const look = new LookControls(canvas)
// Without smoothKeyboard, a key pressed right after the wheel does nothing.
const lenis = new Lenis({ smoothKeyboard: true })
let mode: Mode = 'depth'
let depth = 1
let showDepth = 0

function setMode(next: Mode) {
  mode = next
  explainText.textContent = explain[next]
  for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.mode === next))
  // The room has no depth map to show.
  depthSwitch.disabled = next === 'room'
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
  glass.resize(canvas.width, canvas.height)
  room.resize(innerWidth / innerHeight)
  street.resize(innerWidth / innerHeight)
  cafe.resize(innerWidth / innerHeight)
}
addEventListener('resize', resize)
resize()

const drawStreet = () => renderer.render(street.scene, street.camera)
const drawCafe = () => renderer.render(cafe.scene, cafe.camera)

// Draw every part once while the loading text is still visible.
// Without this, the first look at the glass stops the page for a moment.
glass.render(renderer, 0, { wet: 1, swap: 0.5, wash: 0.5 }, drawStreet, drawCafe)

let before = performance.now()
renderer.setAnimationLoop((now: number) => {
  const seconds = Math.min(0.1, (now - before) / 1000)
  before = now
  // Lenis stops the normal scroll, so it must move the page itself in every frame.
  lenis.raf(now)
  look.update(seconds)

  depth = damp(depth, mode === 'flat' ? 0 : 1, 6, seconds)
  showDepth = damp(showDepth, depthSwitch.checked ? 1 : 0, 8, seconds)

  const progress = lenis.progress
  progressBar.style.transform = `scaleX(${progress})`

  if (mode === 'room') {
    renderer.toneMapping = ACESFilmicToneMapping
    room.update(progress, now / 1000, look.yaw, look.pitch)
    renderer.render(room.scene, room.camera)
    return
  }
  renderer.toneMapping = NoToneMapping

  for (const view of [street, cafe]) {
    view.depth = depth
    view.showDepth = showDepth
  }
  aimStreet(progress)
  aimCafe(progress)
  rain.time = now / 1000
  // It would look odd to have rain on the flat photo or on the depth map.
  rain.material.uniforms.uOpacity.value = depth * (1 - showDepth)

  glass.render(
    renderer,
    now / 1000,
    {
      wet: smoothstep(progress, 0.3, 0.46),
      swap: smoothstep(progress, 0.47, 0.54),
      wash: MathUtils.clamp((progress - 0.55) / 0.17, 0, 1),
    },
    drawStreet,
    drawCafe,
  )
})
document.body.classList.add('is-ready')
