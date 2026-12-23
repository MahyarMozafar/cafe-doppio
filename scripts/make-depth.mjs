// Makes a depth map for each 360° photo: how far away is every point?
//
// 1. An AI model guesses which points are near and which are far.
//    It only knows "nearer" and "farther", not real meters.
// 2. The floor gives us the meters. The camera stood 1.6 m above a flat floor,
//    so for any point on the floor we can calculate the true distance.
//    We compare the guess with the truth and correct the whole picture.
// 3. We save 1 / distance as a 16-bit number, split over the red and green
//    channels. 8 bits is not enough: the floor would look like stairs.
import { mkdir, stat } from 'node:fs/promises'
import { env, pipeline, RawImage } from '@huggingface/transformers'
import sharp from 'sharp'

const photos = { street: 'vignaioli_night', cafe: 'comfy_cafe' }
const W = 1024
const H = 512
const CAMERA_HEIGHT = 1.6
const FARTHEST = 60 // meters. The sky goes here.
const NEAREST = 0.7
// The model reads a wider picture, so the left and right edges match.
const PAD = W / 4
const MODEL_HEIGHT = 770

env.allowRemoteModels = false
env.localModelPath = 'models/'

const latitude = (row) => Math.PI / 2 - ((row + 0.5) / H) * Math.PI
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
// Furniture stands on the floor, so it is always nearer than the floor behind it.
// Taking a low value from each row skips the furniture and finds the floor.
const floorValue = (list) => Float32Array.from(list).sort()[Math.floor(list.length * 0.15)]

async function readWide(file) {
  const flat = await sharp(file, { limitInputPixels: false }).resize(W * 2, H * 2).removeAlpha().raw().toBuffer()
  const wide = Buffer.alloc((W + PAD * 2) * 2 * H * 2 * 3)
  const wideW = (W + PAD * 2) * 2
  for (let y = 0; y < H * 2; y++) {
    for (let x = 0; x < wideW; x++) {
      const from = (y * W * 2 + ((x - PAD * 2 + W * 2) % (W * 2))) * 3
      flat.copy(wide, (y * wideW + x) * 3, from, from + 3)
    }
  }
  return new RawImage(new Uint8ClampedArray(wide), wideW, H * 2, 3)
}

// Reads the model output at the size we want, with smooth steps between pixels.
function resample(tensor) {
  const [h, w] = tensor.dims.slice(-2)
  const src = tensor.data
  const out = new Float32Array(W * H)
  for (let y = 0; y < H; y++) {
    const sy = clamp(((y + 0.5) / H) * h - 0.5, 0, h - 1.001)
    for (let x = 0; x < W; x++) {
      const sx = ((x + PAD + 0.5) / (W + PAD * 2)) * w - 0.5
      const x0 = Math.floor(sx), y0 = Math.floor(sy)
      const fx = sx - x0, fy = sy - y0
      const i = y0 * w + x0
      out[y * W + x] =
        (src[i] * (1 - fx) + src[i + 1] * fx) * (1 - fy) +
        (src[i + w] * (1 - fx) + src[i + w + 1] * fx) * fy
    }
  }
  return out
}

// Finds a and b so that a * guess + b = 1 / distance on the floor.
function fitToFloor(guess) {
  const points = []
  for (let y = 0; y < H; y++) {
    const lat = latitude(y)
    if (lat > -0.35 || lat < -1.0) continue
    points.push([floorValue(guess.subarray(y * W, (y + 1) * W)), Math.sin(-lat) / CAMERA_HEIGHT])
  }
  const n = points.length
  const mx = points.reduce((s, p) => s + p[0], 0) / n
  const my = points.reduce((s, p) => s + p[1], 0) / n
  const a = points.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / points.reduce((s, p) => s + (p[0] - mx) ** 2, 0)
  const b = my - a * mx
  const error = Math.sqrt(points.reduce((s, p) => s + (a * p[0] + b - p[1]) ** 2, 0) / n)
  return { a, b, error }
}

// Removes small bumps, so straight window frames stay straight when we walk
// closer. Each point becomes the average of its neighbours, but neighbours at
// a clearly different distance do not count. That keeps the edges sharp.
// (The real name for this is a bilateral filter.)
function flatten(map, radius = 5, tolerance = 0.05) {
  const out = new Float32Array(map.length)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const here = map[y * W + x]
      let sum = 0
      let total = 0
      for (let dy = -radius; dy <= radius; dy++) {
        const row = clamp(y + dy, 0, H - 1) * W
        for (let dx = -radius; dx <= radius; dx++) {
          const there = map[row + ((x + dx + W) % W)]
          const difference = (there - here) / (here * tolerance)
          const weight = Math.exp(-0.5 * difference * difference - (dx * dx + dy * dy) / (radius * radius))
          sum += there * weight
          total += weight
        }
      }
      out[y * W + x] = sum / total
    }
  }
  return out
}

const model = await pipeline('depth-estimation', 'onnx-community/depth-anything-v2-small', { dtype: 'q8' })
model.processor.image_processor.size = { width: MODEL_HEIGHT, height: MODEL_HEIGHT }
await mkdir('public/scene', { recursive: true })

for (const [name, source] of Object.entries(photos)) {
  const { predicted_depth } = await model(await readWide(`originals/${source}.jpg`))
  const guess = resample(predicted_depth)
  const { a, b, error } = fitToFloor(guess)

  let map = new Float32Array(W * H)
  for (let y = 0; y < H; y++) {
    const lat = latitude(y)
    const floor = Math.sin(-lat) / CAMERA_HEIGHT
    // Right below the camera the model is not reliable, but we know it is floor.
    const useFloor = smooth(-0.9, -1.2, lat)
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      let near = a * guess[i] + b
      near = near * (1 - useFloor) + floor * useFloor
      // Nothing can be below the floor.
      if (lat < 0) near = Math.max(near, floor)
      map[i] = clamp(near, 1 / FARTHEST, 1 / NEAREST)
    }
  }
  for (let pass = 0; pass < 4; pass++) map = flatten(map)

  const pixels = Buffer.alloc(W * H * 3)
  map.forEach((near, i) => {
    const value = Math.round(near * NEAREST * 65535)
    pixels[i * 3] = value >> 8
    pixels[i * 3 + 1] = value & 255
  })
  const file = `public/scene/${name}-depth.png`
  await sharp(pixels, { raw: { width: W, height: H, channels: 3 } }).png({ compressionLevel: 9 }).toFile(file)
  const at = (u, v) => {
    const i = (Math.floor(v * H) * W + Math.floor(u * W)) * 3
    return (NEAREST / (((pixels[i] << 8) | pixels[i + 1]) / 65535)).toFixed(1)
  }
  console.log(`${file}  ${((await stat(file)).size / 1e6).toFixed(2)} MB  model ${predicted_depth.dims}  a=${a.toFixed(4)} b=${b.toFixed(4)} floor error ${error.toFixed(4)}`)
  console.log('  distance in meters along the horizon:', Array.from({ length: 16 }, (_, k) => at((k + 0.5) / 16, 0.47)).join(' '))
}
