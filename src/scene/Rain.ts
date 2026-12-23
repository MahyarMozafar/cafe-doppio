import { BufferAttribute, BufferGeometry, Color, LineSegments, ShaderMaterial } from 'three'

export interface RainOptions {
  drops: number
  /** Width, height and length of the rainy box, in meters. */
  box: [number, number, number]
  color: string
}

/** Falling rain. All the movement happens on the graphics card. */
export class Rain extends LineSegments<BufferGeometry, ShaderMaterial> {
  constructor({ drops, box, color }: RainOptions) {
    const [width, height, length] = box
    const positions = new Float32Array(drops * 2 * 3)
    // 0 for the top of a streak, 1 for the bottom. Plus a different speed for each drop.
    const ends = new Float32Array(drops * 2 * 2)
    for (let i = 0; i < drops; i++) {
      const x = (Math.random() - 0.5) * width
      const y = Math.random() * height
      const z = (Math.random() - 0.5) * length
      const speed = 0.8 + Math.random() * 0.4
      positions.set([x, y, z, x, y, z], i * 6)
      ends.set([0, speed, 1, speed], i * 4)
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(positions, 3))
    geometry.setAttribute('aEnd', new BufferAttribute(ends, 2))

    super(
      geometry,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uHeight: { value: height },
          uColor: { value: new Color(color) },
          uOpacity: { value: 1 },
        },
        vertexShader: /* glsl */ `
          uniform float uTime;
          uniform float uHeight;
          attribute vec2 aEnd;
          varying float vAlpha;
          void main() {
            vec3 p = position;
            p.y = mod(p.y - uTime * 8.0 * aEnd.y, uHeight) - 1.6;
            // The bottom of the streak is lower and a little to the side, like light wind.
            p.y -= aEnd.x * 0.32;
            p.x += (p.y + 1.6) * -0.06;
            vec4 view = modelViewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * view;
            // Hide drops right in front of the eye. Fade the far ones.
            vAlpha = aEnd.x * smoothstep(0.6, 1.8, -view.z) * smoothstep(14.0, 4.0, -view.z);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uOpacity;
          varying float vAlpha;
          void main() {
            gl_FragColor = vec4(uColor, vAlpha * uOpacity * 0.5);
            #include <colorspace_fragment>
          }
        `,
      }),
    )
    this.frustumCulled = false
  }

  set time(seconds: number) {
    this.material.uniforms.uTime.value = seconds
  }
}
