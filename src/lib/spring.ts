// A damped spring stepped on animation frames. Compose's spring() and Flutter's SpringDescription both reduce to
// stiffness and damping ratio at unit mass, so every animated value here is tuned with those two numbers.
// All running springs share one requestAnimationFrame loop, so a dock with six springs costs one callback a frame.
export interface SpringOptions { stiffness?: number; dampingRatio?: number; precision?: number }

const running = new Set<Spring>();
let frame = 0;
let last = 0;

function loop(time: number) {
  // Clamp long frames (a tab in the background) so the integration stays stable.
  const dt = Math.min(0.064, Math.max(0, (time - last) / 1000));
  last = time;
  for (const spring of [...running]) if (spring.advance(dt)) running.delete(spring);
  frame = running.size ? requestAnimationFrame(loop) : 0;
}

function schedule(spring: Spring) {
  running.add(spring);
  if (!frame) { last = performance.now(); frame = requestAnimationFrame(loop); }
}

export class Spring {
  value: number;
  velocity = 0;
  target: number;
  private stiffness = 380;
  private damping = 0;
  private readonly precision: number;

  constructor(initial: number, private readonly onUpdate: (value: number) => void, options: SpringOptions = {}) {
    this.value = initial; this.target = initial;
    this.precision = options.precision ?? 0.001;
    this.tune(options);
  }

  /** Changes the spring for the next motion; a value mid-flight keeps its position and velocity. */
  tune(options: SpringOptions) {
    const ratio = options.dampingRatio ?? (this.damping ? this.damping / (2 * Math.sqrt(this.stiffness)) : 0.8);
    this.stiffness = options.stiffness ?? this.stiffness;
    this.damping = 2 * ratio * Math.sqrt(this.stiffness);
    return this;
  }

  /** Animates towards `target`; a `velocity` hand-off keeps a fling's momentum. */
  to(target: number, velocity?: number, options?: SpringOptions) {
    if (options) this.tune(options);
    this.target = target;
    if (velocity !== undefined) this.velocity = velocity;
    if (reducedMotion()) { this.snap(target); return; }
    schedule(this);
  }

  snap(value: number) {
    running.delete(this);
    this.value = value; this.target = value; this.velocity = 0; this.onUpdate(value);
  }

  stop() { running.delete(this); }

  get running() { return running.has(this); }

  /** One frame of integration; true once the spring has settled. */
  advance(dt: number) {
    let left = dt;
    while (left > 0) {
      const step = Math.min(left, 1 / 240);
      const force = -this.stiffness * (this.value - this.target) - this.damping * this.velocity;
      this.velocity += force * step; this.value += this.velocity * step; left -= step;
    }
    const settled = Math.abs(this.velocity) < this.precision * 10 && Math.abs(this.value - this.target) < this.precision;
    if (settled) { this.value = this.target; this.velocity = 0; }
    this.onUpdate(this.value);
    return settled;
  }
}

/** Flutter's SpringDescription.withDurationAndBounce (unit mass), which the FlClash dock tunes its springs with. */
export function springOf(durationMs: number, bounce = 0): SpringOptions {
  return { stiffness: (2 * Math.PI / (durationMs / 1000)) ** 2, dampingRatio: 1 - bounce };
}

/** compose-miuix's folmeSpring(damping, response). */
export function folme(dampingRatio: number, response: number): SpringOptions {
  return { stiffness: (2 * Math.PI / response) ** 2, dampingRatio };
}

const reducedQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export function reducedMotion() { return !!reducedQuery?.matches; }
