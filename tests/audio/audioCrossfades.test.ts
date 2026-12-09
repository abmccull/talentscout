import { afterEach, describe, expect, it, vi } from "vitest";
import { AudioEngine } from "@/lib/audio/audioEngine";

function createTrack() {
  let gain = 0;
  let playing = false;
  let fade: { from: number; to: number; duration: number; started: number } | undefined;

  return {
    volume(value?: number) {
      if (value !== undefined) {
        gain = value;
        fade = undefined;
      }
      if (!fade) return gain;
      const progress = Math.min(1, (Date.now() - fade.started) / fade.duration);
      return fade.from + (fade.to - fade.from) * progress;
    },
    fade(from: number, to: number, duration: number) {
      fade = { from, to, duration, started: Date.now() };
    },
    playing: () => playing,
    play: () => { playing = true; },
    stop: vi.fn(() => { playing = false; fade = undefined; gain = 0; }),
  };
}

const tracks = new Map<string, ReturnType<typeof createTrack>>();

function getTrack(id: string) {
  const existing = tracks.get(id);
  if (existing) return existing;
  const track = createTrack();
  tracks.set(id, track);
  return track;
}

vi.mock("@/lib/audio/audioAssets", () => ({
  getHowl: getTrack,
  pickMusicVariant: (id: string) => ({ howl: getTrack(id), src: id, isPlaylist: false }),
}));

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("audio crossfades", () => {
  it("mutes current and multiple fading tracks immediately and keeps fade cleanup on schedule", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", {});
    const audio = AudioEngine.getInstance();

    audio.playMusic("observation");
    audio.playAmbience("stadium-crowd");
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(1000);

    audio.playMusic("report-writing");
    audio.playAmbience("office");
    await vi.advanceTimersByTimeAsync(250);
    audio.playMusic("career-hub");
    audio.playAmbience("rain");
    audio.playSFX("click");
    await vi.advanceTimersByTimeAsync(200);

    const firstOutgoing = ["observation", "stadium-crowd"].map(getTrack);
    const secondOutgoing = ["report-writing", "office"].map(getTrack);
    const outgoing = [...firstOutgoing, ...secondOutgoing];
    const current = ["career-hub", "rain", "click"].map(getTrack);

    for (const track of [...outgoing, ...current]) {
      expect(track.playing()).toBe(true);
      expect(track.volume()).toBeGreaterThan(0);
    }
    audio.mute();
    for (const track of [...current, ...outgoing]) expect(track.volume()).toBe(0);

    audio.unmute();
    for (const track of current) expect(track.volume()).toBeGreaterThan(0);
    for (const track of outgoing) expect(track.volume()).toBe(0);

    await vi.advanceTimersByTimeAsync(549);
    for (const track of outgoing) expect(track.stop).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    for (const track of firstOutgoing) expect(track.stop).toHaveBeenCalledOnce();
    for (const track of secondOutgoing) expect(track.stop).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(250);
    for (const track of secondOutgoing) expect(track.stop).toHaveBeenCalledOnce();
    for (const track of current) expect(track.stop).not.toHaveBeenCalled();

    audio.stopAmbience();
    const stoppedAmbience = getTrack("rain");
    expect(stoppedAmbience.playing()).toBe(true);
    audio.mute();
    expect(stoppedAmbience.volume()).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(stoppedAmbience.stop).toHaveBeenCalledOnce();
  });
});
