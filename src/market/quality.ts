/**
 * Keeps the desktop / phone view at 60 fps or better.
 *
 * Watches the real frame interval; if frames run longer than ~1/55 s for about
 * 1.5 s, it steps quality down one level (never up again during the visit, so the
 * picture doesn't keep flipping). Levels:
 *   0  full: device pixel ratio up to 2, ambient occlusion "Medium"
 *   1  pixel ratio up to 1.5, ambient occlusion "Performance"
 *   2  pixel ratio 1.25, no ambient occlusion
 *   3  pixel ratio 1, no post-processing at all
 * In a headset this is paused (the engine manages VR frame rate itself).
 */
export class FrameGovernor {
  level = 0;
  /** Smoothed frame interval (s) and frames per second, for the ?fps readout. */
  avg = 1 / 60;
  private slow = 0;
  private settle = 2; // ignore the first seconds (shader compiles, model loading)

  constructor(private apply: (level: number) => void, private maxLevel = 3) {}

  get fps() {
    return Math.round(1 / this.avg);
  }

  update(dt: number) {
    if (dt <= 0 || dt > 0.5) return;
    this.avg += (dt - this.avg) * 0.05;
    if (this.settle > 0) {
      this.settle -= dt;
      return;
    }
    this.slow = this.avg > 1 / 55 ? this.slow + dt : 0;
    if (this.slow > 1.5 && this.level < this.maxLevel) {
      this.level++;
      this.slow = 0;
      this.settle = 1.5; // let the new level settle before judging again
      this.apply(this.level);
    }
  }
}
