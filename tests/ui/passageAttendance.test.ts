import { describe, expect, it } from "vitest";
import { PassageAttendance } from "@/components/game/observation/passageAttendance";

describe("fieldwork attendance", () => {
  it("requires continuous play or the five inspected landmarks", () => {
    const viewing = new PassageAttendance();
    expect(viewing.present(0)).toBe(false);
    expect(viewing.present(2.8)).toBe(false);
    viewing.seek(7.9);
    expect(viewing.present(8)).toBe(false);
    viewing.seek(2.7);
    expect(viewing.present(4)).toBe(false);
    expect(viewing.present(8)).toBe(true);
    const reading = new PassageAttendance();
    for (const seconds of [0, 2, 4, 6, 8]) {
      reading.seek(seconds);
      expect(reading.present(seconds)).toBe(seconds === 8);
    }
  });
});
