import {
  LinearMipmapLinearFilter,
  Mesh,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  type WebGLRenderer,
} from 'three'

export interface PanoramaOptions {
  photo: string
  /** Makes the photo brighter (above 1) or darker (below 1). */
  exposure: number
  /** Multiplies red, green and blue. Used to warm up a cold photo. */
  tint: [number, number, number]
}

const FLAT_RADIUS = 50

/** A 360° photo, wrapped around the camera like the inside of a ball. */
export class Panorama {
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(70, 1, 0.05, 200)
  private readonly material: ShaderMaterial
  private readonly target = new Vector3()

  static async load(renderer: WebGLRenderer, options: PanoramaOptions) {
    const photo = await new TextureLoader().loadAsync(options.photo)
    photo.colorSpace = SRGBColorSpace
    photo.minFilter = LinearMipmapLinearFilter
    photo.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    return new Panorama(photo, options)
  }

  private constructor(photo: unknown, options: PanoramaOptions) {
    this.material = new ShaderMaterial({
      uniforms: {
        uPhoto: { value: photo },
        uExposure: { value: options.exposure },
        uTint: { value: new Vector3(...options.tint) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position * ${FLAT_RADIUS.toFixed(1)}, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uPhoto;
        uniform float uExposure;
        uniform vec3 uTint;
        varying vec2 vUv;
        void main() {
          vec3 color = texture2D(uPhoto, vUv).rgb * uTint * uExposure;
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }
      `,
    })

    const ball = new SphereGeometry(1, 128, 64)
    // Turn the ball inside out, because we stand inside it.
    ball.scale(-1, 1, 1)
    const mesh = new Mesh(ball, this.material)
    mesh.frustumCulled = false
    this.scene.add(mesh)
  }

  /** Puts the camera at a place and points it. Longitude and latitude are in radians. */
  aim(position: Vector3, longitude: number, latitude: number) {
    this.camera.position.copy(position)
    direction(longitude, latitude, this.target).add(position)
    this.camera.lookAt(this.target)
  }

  resize(aspect: number) {
    this.camera.aspect = aspect
    // Tall phone screens need a wider view, or you only see a thin strip.
    this.camera.fov = aspect < 1 ? 82 : 66
    this.camera.updateProjectionMatrix()
  }
}

/** The direction for a point on the photo. Longitude 0 is the left edge. */
export function direction(longitude: number, latitude: number, out = new Vector3()) {
  return out.set(
    Math.cos(latitude) * Math.cos(longitude),
    Math.sin(latitude),
    Math.cos(latitude) * Math.sin(longitude),
  )
}
