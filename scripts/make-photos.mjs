// Makes the web versions of the big 360° photos.
// 8k is for computers, 4k is for phones and older graphics cards.
import { mkdir, stat } from 'node:fs/promises'
import sharp from 'sharp'

const photos = { street: 'vignaioli_night', cafe: 'comfy_cafe' }
const sizes = { '8k': 8192, '4k': 4096 }

await mkdir('public/scene', { recursive: true })

const jobs = Object.entries(photos).flatMap(([name, source]) =>
  Object.entries(sizes).map(async ([label, width]) => {
    const file = `public/scene/${name}-${label}.webp`
    await sharp(`originals/${source}.jpg`, { limitInputPixels: false })
      .resize(width, width / 2)
      .webp({ quality: 80, effort: 4 })
      .toFile(file)
    const { size } = await stat(file)
    console.log(`${file}  ${(size / 1e6).toFixed(2)} MB`)
  }),
)
await Promise.all(jobs)
