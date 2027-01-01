// Frame loop with an optional rate limit, for pages that run all day (pets).
//
// maxFps is the ceiling. An action may ask for less with "fps" in its JSON
// (idle 30, sleep 15); poses are sampled by time, so motion keeps its speed.
// Drawing stops while the page is hidden or the loop is paused.

export class FrameLoop {
  constructor(draw, { maxFps, avatar, animator }) {
    Object.assign(this, { draw, maxFps, avatar, animator, paused: false, frames: 0 });
    this._next = 0;
    this._tick = now => {
      this._raf = 0;
      if (this._stopped()) return;
      if (now >= this._next - 2) {
        const step = 1000 / this.fps;
        this._next = Math.max(this._next + step, now + step / 2); // keeps the average rate, never catches up in a burst
        this.frames++;
        this.draw(now);
        this.after?.(); // for what has to follow the drawing
      }
      this._schedule();
    };
    this._wake = () => { this._cancel(); this._schedule(); };
    document.addEventListener('visibilitychange', this._wake);
    avatar.addEventListener('change', this._onChange = () => { this._next = 0; this._wake(); }); // react at once
    this._schedule();
  }

  /** Rate wanted right now. Blending into an action and swinging parts always run at full rate. */
  get fps() {
    const want = this.animator.from || this.animator.lively ? 0 : this.avatar.character.actions[this.avatar.action]?.fps;
    return Math.min(this.maxFps, want || this.maxFps);
  }

  setPaused(on) { this.paused = on; this._wake(); }

  dispose() {
    this._dead = true; this._cancel();
    document.removeEventListener('visibilitychange', this._wake);
    this.avatar.removeEventListener('change', this._onChange);
  }

  _stopped() { return this._dead || this.paused || document.hidden; }
  _cancel() { cancelAnimationFrame(this._raf); clearTimeout(this._timer); this._raf = this._timer = 0; }
  _schedule() {
    if (this._stopped() || this._raf || this._timer) return;
    // sleep through the pause instead of waking up on every screen refresh
    const wait = this._next - performance.now() - 10;
    if (wait > 6) this._timer = setTimeout(() => { this._timer = 0; this._raf = requestAnimationFrame(this._tick); }, wait);
    else this._raf = requestAnimationFrame(this._tick);
  }
}
