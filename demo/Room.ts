import {
  BoxGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  Fog,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  RepeatWrapping,
  Scene,
  SphereGeometry,
  SpotLight,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
  type WebGLRenderer,
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { Rain } from '../src/scene/Rain'

// A simple café made only with code: boxes, cylinders and lamps, all in meters.
// The front wall is at z = 0. The street is at z > 0 and the café at z < 0.

type Point = [number, number, number]

function paint(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.anisotropy = 8
  return texture
}

function bricks(base: string, gap: string, rows = 16) {
  return paint(512, 512, (ctx) => {
    ctx.fillStyle = gap
    ctx.fillRect(0, 0, 512, 512)
    const h = 512 / rows
    for (let row = 0; row < rows; row++) {
      for (let i = -1; i < 8; i++) {
        ctx.fillStyle = base
        ctx.globalAlpha = 0.75 + Math.random() * 0.25
        ctx.fillRect(i * 64 + (row % 2) * 32 + 2, row * h + 2, 60, h - 4)
      }
    }
  })
}

function planks(colors: string[]) {
  return paint(512, 512, (ctx) => {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = colors[i % colors.length]
      ctx.fillRect(0, i * 64, 512, 63)
      ctx.globalAlpha = 0.12
      ctx.fillStyle = '#000'
      for (let k = 0; k < 14; k++) ctx.fillRect(0, i * 64 + Math.random() * 62, 512, 1)
      ctx.fillRect(((i * 197) % 512) | 0, i * 64, 2, 63)
      ctx.globalAlpha = 1
    }
  })
}

export class Room {
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(66, 1, 0.05, 80)
  private readonly rain: Rain
  private readonly path = new CatmullRomCurve3(
    [[-1.8, 1.65, 9], [-0.6, 1.62, 6], [1.45, 1.6, 2.6], [1.6, 1.6, 0], [1.35, 1.6, -2], [0.4, 1.55, -3.9]].map((p) => new Vector3(...p)),
  )
  private readonly gaze = new CatmullRomCurve3(
    [[-0.4, 1.9, 0], [0.2, 1.8, 0], [1.5, 1.5, -2], [1.0, 1.4, -5], [-0.6, 1.35, -7], [-0.4, 1.35, -7.4]].map((p) => new Vector3(...p)),
  )
  private readonly look = new Vector3()

  constructor(renderer: WebGLRenderer, drops: number) {
    const night = new Color('#0a0e1a')
    this.scene.background = night
    this.scene.fog = new Fog(night, 9, 26)
    // Soft light from all sides, so metal and wet stone have something to reflect.
    const maker = new PMREMGenerator(renderer)
    this.scene.environment = maker.fromScene(new RoomEnvironment(), 0.04).texture
    this.scene.environmentIntensity = 0.1
    maker.dispose()

    this.buildStreet()
    this.buildFront()
    this.buildInside()

    this.rain = new Rain({ drops, box: [16, 8, 9], color: '#b9c8e6' })
    this.rain.position.set(0, 1.6, 5.1)
    this.scene.add(this.rain)
  }

  update(progress: number, time: number, yaw: number, pitch: number) {
    const t = MathUtils.smoothstep(progress, 0, 1)
    this.path.getPoint(t, this.camera.position)
    this.look.copy(this.gaze.getPoint(t)).sub(this.camera.position).normalize()
    const longitude = Math.atan2(this.look.z, this.look.x) + yaw
    const latitude = Math.asin(this.look.y) + pitch
    this.look.set(Math.cos(latitude) * Math.cos(longitude), Math.sin(latitude), Math.cos(latitude) * Math.sin(longitude))
    this.camera.lookAt(this.look.add(this.camera.position))
    this.rain.time = time
  }

  resize(aspect: number) {
    this.camera.aspect = aspect
    this.camera.fov = aspect < 1 ? 82 : 66
    this.camera.updateProjectionMatrix()
  }

  private add(geometry: BufferGeometry, material: Material, [x, y, z]: Point, parent: Scene | Group = this.scene) {
    const mesh = new Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.castShadow = mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  private box(size: Point, at: Point, material: Material, parent?: Group) {
    return this.add(new BoxGeometry(...size), material, at, parent)
  }

  private buildStreet() {
    const stone = bricks('#3b4048', '#15181d', 12)
    stone.repeat.set(6, 4)
    const wet = new MeshStandardMaterial({ map: stone, roughness: 0.22, metalness: 0.35 })
    this.add(new PlaneGeometry(26, 14), wet, [0, 0, 7]).rotation.x = -Math.PI / 2
    // Cold light from the night sky.
    const moon = new PointLight('#7f9ce0', 30, 30)
    moon.position.set(-6, 7, 8)
    this.scene.add(moon)
  }

  private buildFront() {
    const wall = bricks('#6d4334', '#2a1c17')
    wall.repeat.set(2, 1.5)
    const brick = new MeshStandardMaterial({ map: wall, roughness: 0.9 })
    const green = new MeshStandardMaterial({ color: '#17352c', roughness: 0.45 })
    // Walls around one big window (left) and one door (right).
    this.box([5, 5, 0.3], [-6, 2.5, 0], brick)
    this.box([5, 5, 0.3], [4.7, 2.5, 0], brick)
    this.box([5.8, 2.1, 0.3], [-0.6, 3.95, 0], brick)
    this.box([4.4, 0.7, 0.36], [-1.3, 0.35, 0], green)
    this.box([0.3, 2.9, 0.36], [0.95, 1.45, 0], green)
    this.box([0.18, 2.9, 0.36], [2.21, 1.45, 0], green)
    for (const x of [-3.45, -2.05, -0.65]) this.box([0.08, 2.2, 0.12], [x, 1.8, 0], green)
    this.box([4.4, 0.08, 0.12], [-1.3, 2.25, 0], green)
    const door = new Group()
    door.position.set(2.1, 0, -0.1)
    door.rotation.y = 1.45
    this.box([0.1, 2.7, 0.06], [-0.05, 1.4, 0], green, door)
    this.box([0.1, 2.7, 0.06], [-0.95, 1.4, 0], green, door)
    this.box([1, 0.8, 0.06], [-0.5, 0.45, 0], green, door)
    this.box([1, 0.12, 0.06], [-0.5, 2.7, 0], green, door)
    this.scene.add(door)

    const sign = paint(1024, 160, (ctx) => {
      ctx.fillStyle = '#10261f'
      ctx.fillRect(0, 0, 1024, 160)
      ctx.fillStyle = '#ffc777'
      ctx.font = '600 104px Georgia, serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('CAFÉ DOPPIO', 512, 86)
    })
    this.box([5.9, 0.75, 0.3], [-0.6, 3.25, 0.16], green)
    this.add(new PlaneGeometry(4.6, 0.72), new MeshBasicMaterial({ map: sign }), [-0.9, 3.25, 0.33])
    const glow = new PointLight('#ffb65c', 9, 8)
    glow.position.set(-0.9, 3, 1.5)
    this.scene.add(glow)
  }

  private buildInside() {
    const wood = planks(['#6e4527', '#7b4e2d', '#5f3b21', '#84562f'])
    wood.repeat.set(2, 3)
    const cream = bricks('#c9a67c', '#8b6d4d')
    cream.repeat.set(3, 1.4)
    const floor = new MeshStandardMaterial({ map: wood, roughness: 0.5 })
    const wall = new MeshStandardMaterial({ map: cream, roughness: 0.95 })
    const plaster = new MeshStandardMaterial({ color: '#4a3a2e', roughness: 1 })
    const dark = new MeshStandardMaterial({ color: '#2b1c13', roughness: 0.55 })
    const steel = new MeshStandardMaterial({ color: '#d5d7da', roughness: 0.22, metalness: 1 })
    const cup = new MeshStandardMaterial({ color: '#f5ede0', roughness: 0.35 })
    const coffee = new MeshStandardMaterial({ color: '#2a1408', roughness: 0.2 })

    this.add(new PlaneGeometry(8, 9), floor, [0, 0.005, -4.5]).rotation.x = -Math.PI / 2
    this.add(new PlaneGeometry(8, 9), plaster, [0, 3.4, -4.5]).rotation.x = Math.PI / 2
    this.box([8, 3.4, 0.2], [0, 1.7, -9], wall)
    this.box([0.2, 3.4, 9], [-4, 1.7, -4.5], plaster)
    this.box([0.2, 3.4, 9], [4, 1.7, -4.5], plaster)

    // The bar, the shelves behind it, and an espresso machine.
    this.box([5.2, 1.05, 0.7], [-0.4, 0.52, -6.9], dark)
    this.box([5.4, 0.07, 0.85], [-0.4, 1.09, -6.9], floor)
    for (const y of [1.6, 2.1, 2.6]) {
      this.box([4.6, 0.05, 0.28], [-0.4, y, -8.75], floor)
      for (let i = 0; i < 13; i++) {
        const tall = 0.1 + ((i * 7) % 5) * 0.035
        this.add(new CylinderGeometry(0.06, 0.05, tall, 20), i % 3 ? cup : steel, [-2.5 + i * 0.35, y + 0.03 + tall / 2, -8.72])
      }
    }
    this.box([1, 0.5, 0.5], [-1.1, 1.42, -6.95], steel)
    this.box([1.08, 0.06, 0.56], [-1.1, 1.7, -6.95], dark)
    for (const x of [-1.35, -0.85]) {
      this.add(new CylinderGeometry(0.05, 0.05, 0.1, 20), dark, [x, 1.36, -6.65])
      this.add(new CylinderGeometry(0.045, 0.03, 0.07, 20), cup, [x, 1.17, -6.62])
    }

    for (const [x, z] of [[-2.6, -1.8], [-2.5, -4.3], [2.8, -4.4]]) this.table(x, z, floor, dark, cup, coffee)

    for (const x of [-2, -0.4, 1.2]) this.lamp([x, 2.25, -6.4], 7)
    this.lamp([-2.5, 2.2, -2.8], 7)
    this.lamp([2.4, 2.3, -3.6], 6)

    const main = new SpotLight('#ffca8a', 60, 14, 1.1, 0.9)
    main.position.set(0.4, 3.3, -3)
    main.target.position.set(-0.6, 0, -5.5)
    main.castShadow = true
    main.shadow.mapSize.set(1024, 1024)
    main.shadow.bias = -0.0005
    main.shadow.normalBias = 0.03
    this.scene.add(main, main.target)
  }

  private table(x: number, z: number, top: Material, leg: Material, cup: Material, coffee: Material) {
    this.add(new CylinderGeometry(0.42, 0.42, 0.04, 40), top, [x, 0.75, z])
    this.add(new CylinderGeometry(0.035, 0.035, 0.74, 12), leg, [x, 0.37, z])
    this.add(new CylinderGeometry(0.26, 0.28, 0.03, 32), leg, [x, 0.02, z])
    this.add(new CylinderGeometry(0.09, 0.06, 0.015, 28), cup, [x + 0.1, 0.78, z + 0.05])
    this.add(new CylinderGeometry(0.045, 0.03, 0.06, 24), cup, [x + 0.1, 0.815, z + 0.05])
    this.add(new CylinderGeometry(0.039, 0.039, 0.004, 24), coffee, [x + 0.1, 0.845, z + 0.05])
    this.add(new TorusGeometry(0.018, 0.005, 8, 16), cup, [x + 0.16, 0.815, z + 0.05])
    for (const side of [-1, 1]) {
      this.box([0.4, 0.05, 0.4], [x + side * 0.72, 0.46, z], leg)
      this.box([0.04, 0.5, 0.4], [x + side * 0.91, 0.72, z], leg)
      for (const a of [-0.17, 0.17]) for (const b of [-0.17, 0.17]) this.box([0.035, 0.45, 0.035], [x + side * 0.72 + a, 0.22, z + b], leg)
    }
  }

  private lamp([x, y, z]: Point, power: number) {
    const bulb = this.add(new SphereGeometry(0.1, 24, 16), new MeshBasicMaterial({ color: '#ffe2ae' }), [x, y, z])
    const wire = this.add(new CylinderGeometry(0.006, 0.006, 3.4 - y, 6), new MeshBasicMaterial({ color: '#120c08' }), [x, (3.4 + y) / 2, z])
    bulb.castShadow = wire.castShadow = false
    const light = new PointLight('#ffb066', power, 7)
    light.position.set(x, y - 0.12, z)
    this.scene.add(light)
  }
}
