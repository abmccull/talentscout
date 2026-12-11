/**
 * AudioEngine — singleton managing music, SFX, and ambience channels via Howler.js.
 *
 * SSR-safe: all Howler access is guarded by `typeof window !== "undefined"`.
 * Volume state is persisted to localStorage under STORAGE_KEY.
 */

// Howler is a client-only library. Import the type only so SSR bundles stay clean.
import type { Howl as HowlType } from "howler";

export type AudioChannel = "music" | "sfx" | "ambience";

export interface VolumeState {
  master: number;
  music: number;
  sfx: number;
  ambience: number;
  muted: boolean;
}

type ChangeListener = (volumes: VolumeState) => void;

const STORAGE_KEY = "talentscout_audio";
const AUDIO_MIX_VERSION = 2;

export const DEFAULT_VOLUMES: VolumeState = {
  master: 0.75,
  music: 0.35,
  sfx: 0.8,
  ambience: 0.35,
  muted: false,
};

const LEGACY_DEFAULT_VOLUMES: VolumeState = {
  master: 0.8,
  music: 0.6,
  sfx: 1,
  ambience: 0.4,
  muted: false,
};

interface PersistedVolumeState extends Partial<VolumeState> {
  mixVersion?: number;
}

function storedVolume(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value))
    : fallback;
}

export function deserializeVolumeState(raw: string | null): VolumeState {
  if (!raw) return { ...DEFAULT_VOLUMES };

  try {
    const parsed = JSON.parse(raw) as PersistedVolumeState;
    const legacyMixWasUntouched = parsed.mixVersion == null
      && parsed.master === LEGACY_DEFAULT_VOLUMES.master
      && parsed.music === LEGACY_DEFAULT_VOLUMES.music
      && parsed.sfx === LEGACY_DEFAULT_VOLUMES.sfx
      && parsed.ambience === LEGACY_DEFAULT_VOLUMES.ambience;

    if (legacyMixWasUntouched) {
      return {
        ...DEFAULT_VOLUMES,
        muted: parsed.muted === true,
      };
    }

    return {
      master: storedVolume(parsed.master, DEFAULT_VOLUMES.master),
      music: storedVolume(parsed.music, DEFAULT_VOLUMES.music),
      sfx: storedVolume(parsed.sfx, DEFAULT_VOLUMES.sfx),
      ambience: storedVolume(parsed.ambience, DEFAULT_VOLUMES.ambience),
      muted: parsed.muted === true,
    };
  } catch {
    return { ...DEFAULT_VOLUMES };
  }
}

const CROSSFADE_DURATION_MS = 1000;

const SFX_COOLDOWNS_MS: Readonly<Record<string, number>> = {
  click: 45,
  "page-turn": 80,
  notification: 250,
  error: 250,
  whistle: 600,
  "season-end-whistle": 1_200,
  "crowd-goal": 600,
  "crowd-miss": 400,
  "crowd-chant": 1_500,
  "report-submit": 800,
  "level-up": 1_200,
  promotion: 1_200,
  achievement: 1_200,
  discovery: 1_200,
  "job-offer": 1_200,
  "calendar-slide": 120,
  travel: 600,
  "camera-shutter": 180,
};

const SFX_GAIN: Readonly<Record<string, number>> = {
  click: 0.34,
};

const DUCKING_SFX = new Set([
  "season-end-whistle",
  "report-submit",
  "level-up",
  "promotion",
  "achievement",
  "discovery",
  "job-offer",
]);

export class AudioEngine {
  private static instance: AudioEngine;

  private volumes: VolumeState;
  private currentMusic: HowlType | null = null;
  private currentAmbience: HowlType | null = null;
  /** Track IDs so we can skip re-loading the same track. */
  private musicId: string | null = null;
  private ambienceId: string | null = null;
  /** Source path of the currently playing music variant (for playlist rotation). */
  private currentMusicSrc: string | null = null;
  /** Deferred playback requests while audio assets are still lazy-loading. */
  private pendingMusicId: string | null = null;
  private pendingAmbienceId: string | null = null;
  private pendingSfxIds = new Set<string>();

  /** Scene mix is temporary and never changes the player's saved settings. */
  private sceneMusicGain = 1;
  private sceneAmbienceGain = 1;
  private musicDuckGain = 1;
  private musicDuckTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSfxAt = new Map<string, number>();
  // One group per cached sound variant, including concurrent plays of that variant.
  private effectGains = new Map<HowlType, number>();
  private scheduledStops = new Map<HowlType, ReturnType<typeof setTimeout>>();

  private listeners = new Set<ChangeListener>();

  private constructor() {
    this.volumes = this.loadVolumes();
  }

  static getInstance(): AudioEngine {
    if (!AudioEngine.instance) {
      AudioEngine.instance = new AudioEngine();
    }
    return AudioEngine.instance;
  }

  // ── Subscription (for React useSyncExternalStore) ──────────────────────────

  subscribe(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    this.listeners.forEach((l) => l(this.volumes));
  }

  // ── Playback ───────────────────────────────────────────────────────────────

  playMusic(trackId: string): void {
    if (!this.isBrowserEnv()) return;
    if (this.musicId === trackId && this.currentMusic?.playing()) return;

    const assets = this.getAssets();
    if (!assets) {
      this.pendingMusicId = trackId;
      this._assetsLoading
        ?.then(() => {
          // Only honor the latest pending request.
          if (this.pendingMusicId === trackId) {
            this.pendingMusicId = null;
            this.playMusic(trackId);
          }
        })
        .catch((err) => {
          console.warn("[AudioEngine] Failed to load audio assets:", err);
        });
      return;
    }
    this.pendingMusicId = null;

    const result = assets.pickMusicVariant(trackId, null);
    const nextHowl = result.howl;

    // For multi-variant playlists: when this track ends, advance to a different one
    if (result.isPlaylist) {
      nextHowl.once("end", () => {
        if (this.musicId === trackId) {
          this.advanceMusicPlaylist(trackId);
        }
      });
    }

    this.crossfade(this.currentMusic, nextHowl, "music");
    this.currentMusic = nextHowl;
    this.musicId = trackId;
    this.currentMusicSrc = result.src;
  }

  /** Advance to the next track in a multi-variant music playlist. */
  private advanceMusicPlaylist(trackId: string): void {
    const assets = this.getAssets();
    if (!assets) return;

    const result = assets.pickMusicVariant(trackId, this.currentMusicSrc);
    const nextHowl = result.howl;

    if (result.isPlaylist) {
      nextHowl.once("end", () => {
        if (this.musicId === trackId) {
          this.advanceMusicPlaylist(trackId);
        }
      });
    }

    this.crossfade(this.currentMusic, nextHowl, "music");
    this.currentMusic = nextHowl;
    this.currentMusicSrc = result.src;
  }

  playSFX(sfxId: string): void {
    if (!this.isBrowserEnv()) return;
    const assets = this.getAssets();
    if (!assets) {
      if (this.pendingSfxIds.has(sfxId)) return;
      this.pendingSfxIds.add(sfxId);
      this._assetsLoading
        ?.then(() => {
          this.pendingSfxIds.delete(sfxId);
          this.playSFX(sfxId);
        })
        .catch((err) => {
          this.pendingSfxIds.delete(sfxId);
          console.warn("[AudioEngine] Failed to load audio assets:", err);
        });
      return;
    }

    const now = Date.now();
    const cooldown = SFX_COOLDOWNS_MS[sfxId] ?? 0;
    const lastPlayedAt = this.lastSfxAt.get(sfxId) ?? Number.NEGATIVE_INFINITY;
    if (now - lastPlayedAt < cooldown) return;

    const howl = assets.getHowl(sfxId, "sfx");
    const gain = SFX_GAIN[sfxId] ?? 1;
    this.effectGains.set(howl, gain);
    howl.volume(this.effectiveVolume("sfx") * gain);
    howl.play();
    this.lastSfxAt.set(sfxId, now);

    if (DUCKING_SFX.has(sfxId)) this.duckMusic();
  }

  playAmbience(ambienceId: string): void {
    if (!this.isBrowserEnv()) return;
    if (this.ambienceId === ambienceId && this.currentAmbience?.playing()) return;

    const assets = this.getAssets();
    if (!assets) {
      this.pendingAmbienceId = ambienceId;
      this._assetsLoading
        ?.then(() => {
          // Only honor the latest pending request.
          if (this.pendingAmbienceId === ambienceId) {
            this.pendingAmbienceId = null;
            this.playAmbience(ambienceId);
          }
        })
        .catch((err) => {
          console.warn("[AudioEngine] Failed to load audio assets:", err);
        });
      return;
    }
    this.pendingAmbienceId = null;
    const nextHowl = assets.getHowl(ambienceId, "ambience");
    this.crossfade(this.currentAmbience, nextHowl, "ambience");
    this.currentAmbience = nextHowl;
    this.ambienceId = ambienceId;
  }

  private backgroundSuspended = false;
  private resumeMusicAfterBackground = false;
  private resumeAmbienceAfterBackground = false;

  /**
   * Immediately pause looping channels when the native mobile app enters the
   * background or is interrupted by a phone call, without modifying saved volume.
   */
  pauseForBackground(): void {
    if (!this.isBrowserEnv() || this.backgroundSuspended) return;
    this.backgroundSuspended = true;
    this.resumeMusicAfterBackground = Boolean(this.currentMusic?.playing());
    this.resumeAmbienceAfterBackground = Boolean(this.currentAmbience?.playing());
    if (this.currentMusic?.playing()) {
      this.currentMusic.pause();
    }
    if (this.currentAmbience?.playing()) {
      this.currentAmbience.pause();
    }
    for (const [howl, timer] of this.scheduledStops.entries()) {
      clearTimeout(timer);
      this.scheduledStops.delete(howl);
      howl.stop();
    }
  }

  /**
   * Resume WebAudio context and any looping channels that were active prior to
   * background suspension or an iOS audio interruption.
   */
  resumeFromBackground(): void {
    if (!this.isBrowserEnv()) return;
    void import("howler")
      .then(({ Howler }) => {
        const ctx = Howler.ctx;
        if (ctx && ctx.state !== "running") {
          void ctx.resume().catch(() => {});
        }
      })
      .catch(() => {});

    if (!this.backgroundSuspended) return;
    this.backgroundSuspended = false;
    if (this.resumeMusicAfterBackground && this.currentMusic && !this.volumes.muted) {
      if (this.currentMusic.state() === "unloaded") this.currentMusic.load();
      this.currentMusic.volume(this.effectiveVolume("music"));
      if (!this.currentMusic.playing()) this.currentMusic.play();
    }
    if (this.resumeAmbienceAfterBackground && this.currentAmbience && !this.volumes.muted) {
      if (this.currentAmbience.state() === "unloaded") this.currentAmbience.load();
      this.currentAmbience.volume(this.effectiveVolume("ambience"));
      if (!this.currentAmbience.playing()) this.currentAmbience.play();
    }
    this.resumeMusicAfterBackground = false;
    this.resumeAmbienceAfterBackground = false;
  }

  stopMusic(): void {
    if (!this.isBrowserEnv()) return;
    this.pendingMusicId = null;
    this.resumeMusicAfterBackground = false;
    if (this.currentMusic) {
      this.fadeOut(this.currentMusic, CROSSFADE_DURATION_MS, true);
      this.currentMusic = null;
      this.musicId = null;
      this.currentMusicSrc = null;
    }
  }

  stopAmbience(): void {
    if (!this.isBrowserEnv()) return;
    this.pendingAmbienceId = null;
    this.resumeAmbienceAfterBackground = false;
    if (this.currentAmbience) {
      this.fadeOut(this.currentAmbience, CROSSFADE_DURATION_MS, false);
      this.currentAmbience = null;
      this.ambienceId = null;
    }
  }

  // ── Volume control ─────────────────────────────────────────────────────────

  setVolume(channel: AudioChannel | "master", value: number): void {
    const clamped = Math.max(0, Math.min(1, value));
    this.volumes = { ...this.volumes, [channel]: clamped };
    this.applyVolumes();
    this.persistVolumes();
    this.notify();
  }

  /** Apply a temporary scene mix without modifying persisted channel settings. */
  setSceneMix(mix: { musicGain: number; ambienceGain: number }): void {
    this.sceneMusicGain = this.clamp01(mix.musicGain);
    this.sceneAmbienceGain = this.clamp01(mix.ambienceGain);
    this.applyVolumes();
  }

  getVolumes(): VolumeState {
    // Return the same reference — this.volumes is replaced (never mutated)
    // by setVolume/mute/unmute, so callers already get a stable snapshot.
    // Returning a spread copy here would break useSyncExternalStore, which
    // compares snapshots with Object.is and would see every call as a change.
    return this.volumes;
  }

  mute(): void {
    this.volumes = { ...this.volumes, muted: true };
    this.applyVolumes();
    // Silence retiring tracks now and leave their scheduled cleanup intact.
    for (const howl of this.scheduledStops.keys()) howl.volume(0);
    this.persistVolumes();
    this.notify();
  }

  unmute(): void {
    this.volumes = { ...this.volumes, muted: false };
    this.applyVolumes();
    this.persistVolumes();
    this.notify();
  }

  toggleMute(): void {
    if (this.volumes.muted) {
      this.unmute();
    } else {
      this.mute();
    }
  }

  resetToDefaults(): void {
    this.volumes = { ...DEFAULT_VOLUMES };
    this.applyVolumes();
    this.persistVolumes();
    this.notify();
  }

  // ── Crossfade ──────────────────────────────────────────────────────────────

  crossfade(
    fromHowl: HowlType | null,
    toHowl: HowlType,
    channel: "music" | "ambience",
    durationMs = CROSSFADE_DURATION_MS,
  ): void {
    if (!this.isBrowserEnv()) return;
    const targetVol = this.effectiveVolume(channel);

    if (fromHowl && fromHowl !== toHowl) {
      fromHowl.fade(fromHowl.volume(), 0, durationMs);
      this.scheduleStop(fromHowl, durationMs, channel === "music");
    }

    // Start new track at 0 and fade in to target volume.
    this.cancelScheduledStop(toHowl);
    if (typeof toHowl.state === "function" && toHowl.state() === "unloaded") {
      toHowl.load();
    }
    toHowl.volume(0);
    if (!toHowl.playing()) {
      toHowl.play();
    }
    toHowl.fade(0, targetVol, durationMs);
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  private fadeOut(
    howl: HowlType,
    durationMs = CROSSFADE_DURATION_MS,
    unloadAfterStop = false,
  ): void {
    howl.fade(howl.volume(), 0, durationMs);
    this.scheduleStop(howl, durationMs, unloadAfterStop);
  }

  private scheduleStop(
    howl: HowlType,
    durationMs: number,
    unloadAfterStop = false,
  ): void {
    this.cancelScheduledStop(howl);
    const timer = setTimeout(() => {
      this.scheduledStops.delete(howl);
      howl.stop();
      if (unloadAfterStop && typeof howl.unload === "function") {
        howl.unload();
      }
    }, durationMs);
    this.scheduledStops.set(howl, timer);
  }

  private cancelScheduledStop(howl: HowlType): void {
    const timer = this.scheduledStops.get(howl);
    if (timer) clearTimeout(timer);
    this.scheduledStops.delete(howl);
  }

  /** Returns the effective (possibly muted) volume for a given channel. */
  private effectiveVolume(channel: AudioChannel): number {
    if (this.volumes.muted) return 0;
    const sceneGain = channel === "music"
      ? this.sceneMusicGain * this.musicDuckGain
      : channel === "ambience"
        ? this.sceneAmbienceGain
        : 1;
    return this.volumes.master * this.volumes[channel] * sceneGain;
  }

  private duckMusic(durationMs = 1_250): void {
    if (this.musicDuckTimer) clearTimeout(this.musicDuckTimer);

    this.musicDuckGain = 0.28;
    if (this.currentMusic) {
      this.currentMusic.fade(this.currentMusic.volume(), this.effectiveVolume("music"), 120);
    }

    this.musicDuckTimer = setTimeout(() => {
      this.musicDuckTimer = null;
      this.musicDuckGain = 1;
      if (this.currentMusic) {
        this.currentMusic.fade(this.currentMusic.volume(), this.effectiveVolume("music"), 260);
      }
    }, durationMs);
  }

  private clamp01(value: number): number {
    return Math.max(0, Math.min(1, value));
  }

  /** Re-apply current volume state to live Howl instances. */
  private applyVolumes(): void {
    if (!this.isBrowserEnv()) return;
    const sfx = this.effectiveVolume("sfx");
    for (const [effect, gain] of this.effectGains) effect.volume(sfx * gain);
    if (this.currentMusic) {
      this.currentMusic.volume(this.effectiveVolume("music"));
    }
    if (this.currentAmbience) {
      this.currentAmbience.volume(this.effectiveVolume("ambience"));
    }
  }

  private persistVolumes(): void {
    if (!this.isBrowserEnv()) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        mixVersion: AUDIO_MIX_VERSION,
        ...this.volumes,
      }));
    } catch {
      // localStorage may be unavailable in some environments — ignore silently.
    }
  }

  private loadVolumes(): VolumeState {
    if (!this.isBrowserEnv()) return { ...DEFAULT_VOLUMES };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const volumes = deserializeVolumeState(raw);
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        mixVersion: AUDIO_MIX_VERSION,
        ...volumes,
      }));
      return volumes;
    } catch {
      return { ...DEFAULT_VOLUMES };
    }
  }

  private isBrowserEnv(): boolean {
    return typeof window !== "undefined";
  }

  /**
   * Lazy-cached reference to the getHowl function from audioAssets.
   * Loaded via dynamic import() on first use — works in both browser and Electron.
   */
  private _getHowlFn: ((id: string, channel: "music" | "sfx" | "ambience") => HowlType) | null = null;
  private _pickMusicVariantFn: ((assetId: string, excludeSrc?: string | null) => { howl: HowlType; src: string; isPlaylist: boolean }) | null = null;
  private _assetsLoading: Promise<void> | null = null;

  private getAssets(): {
    getHowl: (id: string, channel: "music" | "sfx" | "ambience") => HowlType;
    pickMusicVariant: (assetId: string, excludeSrc?: string | null) => { howl: HowlType; src: string; isPlaylist: boolean };
  } | null {
    if (this._getHowlFn && this._pickMusicVariantFn) {
      return { getHowl: this._getHowlFn, pickMusicVariant: this._pickMusicVariantFn };
    }
    // Kick off lazy load if not started
    if (!this._assetsLoading) {
      this._assetsLoading = import("./audioAssets").then((mod) => {
        this._getHowlFn = mod.getHowl;
        this._pickMusicVariantFn = mod.pickMusicVariant;
      });
    }
    return null; // Not ready yet — callers silently skip
  }
}
