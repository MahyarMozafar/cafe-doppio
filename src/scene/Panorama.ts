import {
  LinearMipmapLinearFilter,
  Mesh,
  NearestFilter,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector3,
  type WebGLRenderer,
} from 'three'

export interface PanoramaOptions {
  photo: string
  /** Made by scripts/make-depth.mjs. Red and green together hold 1 / distance. */
  depth: string
  /** Makes the photo brighter (above 1) or darker (below 1). */
  exposure: number
  /** Multiplies red, green and blue. Used to warm up a cold photo. */
  tint: [number, number, number]
  /** Above 1 makes dark parts darker, so the lamps stand out. */
  contrast: number
  /** Distance in meters that is shown as white in the depth view. */
  whiteAt: number
  /** Fewer points for phones. The depth map has 1024 x 512. */
  detail: number
}

const FLAT_RADIUS = 50
// These two must match scripts/make-depth.mjs.
const NEAREST = 0.7
const FARTHEST = 60

/**
 * A 360° photo, wrapped around the camera like the inside of a ball.
 * With depth on, every point of the ball moves to its real distance,
 * so the ball takes the shape of the room.
 */
export class Panorama {
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(70, 1, 0.05, 200)
  private readonly material: ShaderMaterial
  private readonly target = new Vector3()

  static async load(renderer: WebGLRenderer, options: PanoramaOptions) {
    const loader = new TextureLoader()
    const [photo, depth] = await Promise.all([loader.loadAsync(options.photo), loader.loadAsync(options.depth)])
    photo.colorSpace = SRGBColorSpace
    photo.minFilter = LinearMipmapLinearFilter
    photo.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    // The depth picture holds numbers, not colors. Blending two pixels would break them.
    depth.minFilter = NearestFilter
    depth.magFilter = NearestFilter
    depth.generateMipmaps = false
    depth.flipY = false
    return new Panorama(photo, depth, options)
  }

  private constructor(photo: Texture, depth: Texture, options: PanoramaOptions) {
    this.material = new ShaderMaterial({
      uniforms: {
        uPhoto: { value: photo },
        uDepthMap: { value: depth },
        uDepth: { value: 0 },
        uShowDepth: { value: 0 },
        uWhiteAt: { value: options.whiteAt },
        uContrast: { value: options.contrast },
        uExposure: { value: options.exposure },
        uTint: { value: new Vector3(...options.tint) },
      },
      vertexShader: /* glsl */ `
        uniform sampler2D uDepthMap;
        uniform float uDepth;
        varying vec2 vUv;
        varying float vDistance;

        float readDistance() {
          ivec2 size = textureSize(uDepthMap, 0);
          ivec2 pixel = ivec2(round(vec2(uv.x, 1.0 - uv.y) * vec2(size)));
          // The right edge is the same place as the left edge.
          pixel.x = pixel.x % size.x;
          pixel.y = min(pixel.y, size.y - 1);
          vec2 parts = texelFetch(uDepthMap, pixel, 0).rg * 255.0;
          float near = (parts.r * 256.0 + parts.g) / 65535.0;
          return clamp(${NEAREST.toFixed(2)} / max(near, 0.0001), ${NEAREST.toFixed(2)}, ${FARTHEST.toFixed(1)});
        }

        void main() {
          vUv = uv;
          vDistance = readDistance();
          float radius = mix(${FLAT_RADIUS.toFixed(1)}, vDistance, uDepth);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position * radius, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uPhoto;
        uniform float uExposure;
        uniform float uContrast;
        uniform float uShowDepth;
        uniform float uWhiteAt;
        uniform vec3 uTint;
        varying vec2 vUv;
        varying float vDistance;
        void main() {
          // At the edge of an object these values can fall a bit outside their range.
          // pow() of a negative number gives a broken pixel, and blur makes it a big black spot.
          vec3 photo = max(texture2D(uPhoto, vUv).rgb, 0.0);
          float distance = max(vDistance, ${NEAREST.toFixed(2)});
          vec3 color = pow(photo, vec3(uContrast)) * uTint * uExposure;
          vec3 gray = vec3(pow(min(1.0, uWhiteAt / distance), 1.4));
          gl_FragColor = vec4(mix(color, gray, uShowDepth), 1.0);
          #include <colorspace_fragment>
        }
      `,
    })

    const ball = new SphereGeometry(1, options.detail, options.detail / 2)
    // Turn the ball inside out, because we stand inside it.
    ball.scale(-1, 1, 1)
    const mesh = new Mesh(ball, this.material)
    mesh.frustumCulled = false
    this.scene.add(mesh)
  }

  /** 0 is a flat photo, 1 is the full shape of the room. */
  set depth(amount: number) {
    this.material.uniforms.uDepth.value = amount
  }

  /** 0 shows the photo, 1 shows the gray depth map. */
  set showDepth(amount: number) {
    this.material.uniforms.uShowDepth.value = amount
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
