import { playEyeTestClip, type EyeTestClip, type EyeTestPossession } from "@/engine/observation/eyeTestPossessions";

const films = new WeakMap<EyeTestClip, EyeTestPossession>();

/** Session recordings are immutable. A mounted watch consumes the same parsed
 * film and camera director that its setup screen or preceding pause prepared. */
export function preparedFilm(clip: EyeTestClip) {
  let film = films.get(clip);
  if (!film) {
    film = playEyeTestClip(clip);
    films.set(clip, film);
  }
  return film.frames.length ? film : undefined;
}

export function scheduleFilmPreparation(clip: EyeTestClip, canvasBounds?: () => DOMRect | undefined) {
  let cancelled = false;
  const warm = () => {
    const film = preparedFilm(clip);
    if (!film || clip.v === 1 || cancelled) return;
    if (clip.v === 3 && clip.performanceRevision === 2) {
      void import("./touchline/touchlineScene").then(({ loadTouchlineSceneAssets }) => {
        if (!cancelled) return loadTouchlineSceneAssets(clip.ground);
      }).catch(() => { /* Mount retries the same local assets. */ });
    }
    const bounds = canvasBounds?.();
    if (bounds?.height && bounds.width) {
      const aspect = Math.round(bounds.width) / Math.round(bounds.height);
      void import("./touchline/passageCamera").then(({ createPassageCamera }) => {
        if (!cancelled) createPassageCamera(film, aspect);
      }).catch(() => { /* A resize or new watch builds its director on demand. */ });
    }
  };
  const idle = window.requestIdleCallback?.(warm);
  const timer = idle === undefined ? window.setTimeout(warm, 100) : undefined;
  return () => {
    cancelled = true;
    if (idle !== undefined) window.cancelIdleCallback(idle);
    window.clearTimeout(timer);
  };
}
