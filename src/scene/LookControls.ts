// Lets the visitor look around by dragging, or with the left and right keys.
// It only keeps two angles. The scene adds them to its own camera direction.

const MAX_PITCH = 0.9
const KEY_STEP = 0.18

export class LookControls {
  yaw = 0
  pitch = 0
  private targetYaw = 0
  private targetPitch = 0
  private lastX = 0
  private lastY = 0
  private dragging = false

  constructor(private element: HTMLElement) {
    // On phones, up and down must still scroll the page. Only sideways turns the view.
    element.style.touchAction = 'pan-y'
    element.addEventListener('pointerdown', this.start)
    element.addEventListener('pointermove', this.move)
    element.addEventListener('pointerup', this.stop)
    element.addEventListener('pointercancel', this.stop)
    window.addEventListener('keydown', this.key)
  }

  // Moves the real angles softly toward the target angles.
  update(seconds: number) {
    const soft = 1 - Math.exp(-seconds * 9)
    this.yaw += (this.targetYaw - this.yaw) * soft
    this.pitch += (this.targetPitch - this.pitch) * soft
  }

  reset() {
    // Take the short way back, even after a few full turns.
    const turn = Math.PI * 2
    this.yaw -= Math.round(this.yaw / turn) * turn
    this.targetYaw = 0
    this.targetPitch = 0
  }

  private start = (event: PointerEvent) => {
    if (event.button !== 0) return
    this.dragging = true
    this.lastX = event.clientX
    this.lastY = event.clientY
    this.element.setPointerCapture(event.pointerId)
    this.element.classList.add('is-dragging')
  }

  private move = (event: PointerEvent) => {
    if (!this.dragging) return
    const speed = 2.2 / this.element.clientHeight
    this.targetYaw -= (event.clientX - this.lastX) * speed
    if (event.pointerType === 'mouse') {
      const pitch = this.targetPitch + (event.clientY - this.lastY) * speed
      this.targetPitch = Math.min(MAX_PITCH, Math.max(-MAX_PITCH, pitch))
    }
    this.lastX = event.clientX
    this.lastY = event.clientY
  }

  private stop = () => {
    this.dragging = false
    this.element.classList.remove('is-dragging')
  }

  private key = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLInputElement) return
    if (event.key === 'ArrowLeft') this.targetYaw -= KEY_STEP
    if (event.key === 'ArrowRight') this.targetYaw += KEY_STEP
  }
}
