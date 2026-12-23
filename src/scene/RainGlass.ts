import {
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three'

export interface GlassState {
  /** 0 is clear glass, 1 is a fully wet and foggy window. */
  wet: number
  /** 0 shows the first scene behind the glass, 1 shows the second. */
  swap: number
  /** 0 to 1: how much of the window is washed clean, from top to bottom. */
  wash: number
}

type Draw = (renderer: WebGLRenderer) => void

/**
 * A wet window between two scenes.
 *
 * The trick: while the glass is fully foggy, you cannot see details. That is
 * when we swap the street for the café. Then the water washes the fog away and
 * you are already inside.
 */
export class RainGlass {
  private readonly targets = [this.makeTarget(), this.makeTarget()]
  private readonly scene = new Scene()
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly material: ShaderMaterial

  constructor() {
    this.material = new ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uFrom: { value: this.targets[0].texture },
        uTo: { value: this.targets[1].texture },
        uSize: { value: new Vector2(1, 1) },
        uTime: { value: 0 },
        uWet: { value: 0 },
        uSwap: { value: 0 },
        uWash: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: glassShader,
    })
    this.scene.add(new Mesh(new PlaneGeometry(2, 2), this.material))
  }

  resize(width: number, height: number) {
    for (const target of this.targets) target.setSize(width, height)
    this.material.uniforms.uSize.value.set(width, height)
  }

  render(renderer: WebGLRenderer, time: number, state: GlassState, from: Draw, to: Draw) {
    // No glass to draw? Then skip the extra work.
    if (state.wet <= 0) return from(renderer)
    if (state.wash >= 1) return to(renderer)

    if (state.swap < 1) {
      renderer.setRenderTarget(this.targets[0])
      from(renderer)
    }
    if (state.swap > 0) {
      renderer.setRenderTarget(this.targets[1])
      to(renderer)
    }
    renderer.setRenderTarget(null)

    const { uniforms } = this.material
    uniforms.uTime.value = time
    uniforms.uWet.value = state.wet
    uniforms.uSwap.value = state.swap
    uniforms.uWash.value = state.wash
    renderer.render(this.scene, this.camera)
  }

  private makeTarget() {
    return new WebGLRenderTarget(1, 1, {
      type: HalfFloatType,
      // Smaller copies of the picture make the blur cheap.
      generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      samples: 4,
    })
  }
}

const glassShader = /* glsl */ `
  uniform sampler2D uFrom;
  uniform sampler2D uTo;
  uniform vec2 uSize;
  uniform float uTime;
  uniform float uWet;
  uniform float uSwap;
  uniform float uWash;
  varying vec2 vUv;

  vec3 random3(vec2 cell) {
    vec3 p = fract(vec3(cell.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yzz) * p.zyx);
  }

  // Soft random line, used so the water does not come down in a straight row.
  float wave(float x) {
    float i = floor(x);
    float f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(random3(vec2(i, 7.0)).x, random3(vec2(i + 1.0, 7.0)).x, f);
  }

  // Small drops that sit still, then slowly dry up.
  // Returns: xy = how the drop bends the view, z = how much drop is here.
  vec3 stillDrops(vec2 p, float scale, float amount) {
    vec2 grid = p * scale;
    vec2 cell = floor(grid);
    vec3 r = random3(cell + scale);
    vec2 toDrop = fract(grid) - 0.5 - (r.xy - 0.5) * 0.6;
    float life = fract(r.z * 13.0 + uTime * 0.04);
    float size = (0.08 + 0.24 * r.z * r.z) * smoothstep(0.0, 0.1, life) * smoothstep(1.0, 0.6, life);
    size *= step(r.x * 0.7 + r.y * 0.3, amount);
    float drop = smoothstep(size, size * 0.55, length(toDrop));
    return vec3(-toDrop * drop / scale * 3.0, drop);
  }

  // Big drops: they grow, get heavy, then run down and leave a clean line.
  // Returns the same as above, plus w = the clean line.
  vec4 runningDrops(vec2 p, float columns, float amount) {
    vec2 grid = p * vec2(columns, 1.35);
    float column = floor(grid.x);
    grid.y += random3(vec2(column, columns)).x * 5.0;
    vec2 cell = vec2(column, floor(grid.y));
    vec3 r = random3(cell + columns * 3.0);
    vec2 inCell = fract(grid) - 0.5;

    float life = fract(uTime * (0.08 + 0.08 * r.y) + r.z);
    float fall = smoothstep(0.35, 0.95, life);
    float y = mix(0.44, -0.44, fall);
    float bend = sin(inCell.y * 9.0 + r.x * 6.3) * 0.09;
    float x = (r.x - 0.5) * 0.5 + bend;

    // Undo the tall cells, so the drops are round.
    vec2 toDrop = vec2(inCell.x - x, (inCell.y - y) * columns / 1.35);
    vec2 shape = toDrop;
    shape.x *= 1.0 + 1.6 * max(0.0, shape.y);
    shape.y *= shape.y > 0.0 ? 0.65 : 1.0;
    float alive = step(r.y * 0.6 + r.z * 0.4, amount);
    float size = (0.11 + 0.1 * r.y) * smoothstep(0.0, 0.3, life) * smoothstep(1.0, 0.94, life) * alive;
    float drop = smoothstep(size, size * 0.6, length(shape));

    float above = smoothstep(y, y + 0.04, inCell.y) * smoothstep(0.47, 0.4, inCell.y);
    float trail = smoothstep(size * 0.75, size * 0.35, abs(toDrop.x)) * above * smoothstep(1.0, 0.85, life);
    return vec4(-toDrop * drop / columns * 1.6, drop, trail * fall);
  }

  vec3 look(vec2 uv, float lod) {
    uv = clamp(uv, 0.002, 0.998);
    vec3 color = vec3(0.0);
    if (uSwap < 1.0) color += textureLod(uFrom, uv, lod).rgb * (1.0 - uSwap);
    if (uSwap > 0.0) color += textureLod(uTo, uv, lod).rgb * uSwap;
    return color;
  }

  // Takes 20 samples in a spiral. The noise turns blocky steps into fine grain.
  vec3 foggy(vec2 uv, float amount) {
    float radius = 0.05 * amount;
    float lod = log2(max(1.0, radius * uSize.y * 0.35));
    float turn = random3(gl_FragCoord.xy).x * 6.283;
    vec3 color = vec3(0.0);
    for (int i = 0; i < 20; i++) {
      float k = float(i) + 0.5;
      float angle = k * 2.39996 + turn;
      vec2 offset = vec2(cos(angle), sin(angle)) * sqrt(k / 20.0) * radius;
      color += look(uv + offset * vec2(uSize.y / uSize.x, 1.0), lod);
    }
    return color / 20.0;
  }

  void main() {
    vec2 p = vec2(vUv.x * uSize.x / uSize.y, vUv.y);

    // The clean water comes from the top. "edge" is the wet line at its front.
    float front = uWash * 1.75 - 0.05 - 0.4 * wave(p.x * 3.0) - 0.22 * wave(p.x * 11.0 + 5.0);
    float distanceToFront = front - (1.0 - vUv.y);
    float washed = smoothstep(0.0, 0.05, distanceToFront);
    float edge = smoothstep(-0.05, 0.0, distanceToFront) * (1.0 - washed) * step(0.001, uWash);

    float amount = uWet * (1.0 - washed);
    vec3 small = stillDrops(p, 26.0, amount) + stillDrops(p + 3.7, 44.0, amount * 0.8);
    vec4 big = runningDrops(p, 7.0, amount) + runningDrops(p + 1.3, 11.0, amount * 0.8);

    vec2 bend = small.xy + big.xy;
    bend.y += edge * 0.05;
    bend.x *= uSize.y / uSize.x;

    float water = clamp(small.z + big.z + big.w * 0.9 + edge, 0.0, 1.0);
    float fog = smoothstep(0.0, 0.9, uWet) * (1.0 - washed) * (1.0 - water);

    vec3 color = fog > 0.01 ? foggy(vUv + bend, fog) : look(vUv + bend, 0.0);
    // Fog is water in the air, so it catches a little light of its own.
    color = mix(color, color * 0.8 + vec3(0.035, 0.03, 0.028), fog);
    // A small bright spot on top of each big drop makes it look round.
    color += (small.z + big.z) * smoothstep(0.002, 0.012, -bend.y) * 0.12;

    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`
