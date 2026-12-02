/** Track continuous viewing across pauses or all five deliberately inspected two-second landmarks. */
export class PassageAttendance {
  private watchedUntil = 0;
  private lastLandmark = -1;
  private continuous = true;

  seek(seconds: number) {
    this.continuous = seconds <= this.watchedUntil;
  }

  present(seconds: number) {
    if (this.continuous) this.watchedUntil = Math.max(this.watchedUntil, seconds);
    const nextLandmark = this.lastLandmark + 1;
    if (Math.abs(seconds - nextLandmark * 2) < .025) this.lastLandmark = nextLandmark;
    return this.watchedUntil >= 8 || this.lastLandmark === 4;
  }
}
