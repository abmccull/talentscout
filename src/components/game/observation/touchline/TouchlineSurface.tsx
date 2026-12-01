"use client";

import { useEffect, useRef, useState } from "react";
import type { EyeTestPossession } from "@/engine/observation/eyeTestPossessions";
import { clockSeconds, type PlaybackClock, type LensAngle } from "./filmCamera";
import type { createTouchlineScene } from "./touchlineScene";

type FilmScene = Awaited<ReturnType<typeof createTouchlineScene>>;
type RenderState = "loading" | "ready" | "unavailable";

interface Props {
  possession: EyeTestPossession;
  seconds: number;
  selectedId: string | null;
  cameraId: string | null;
  angle: LensAngle;
  clock?: PlaybackClock;
  onSelect?: (id: string) => void;
  onPresented?: (seconds: number, ballScreenX?: number) => void;
  onRenderState: (state: RenderState) => void;
}

export function TouchlineSurface(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<FilmScene | undefined>(undefined);
  const refresh = useRef<(() => void) | undefined>(undefined);
  const current = useRef(props);
  const [state, setState] = useState<RenderState>("loading");
  const clipId = props.possession.clip.id;
  const lastFrame = props.possession.frames.length;
  useEffect(() => {
    current.current = props;
    refresh.current?.();
  }, [props]);

  useEffect(() => {
    const element = canvas.current!;
    let stopped = false;
    let lost = false;
    let visible = false;
    let requested = false;
    let frame = 0;
    let lastDraw = "";
    let lastStatus: RenderState | undefined;
    let controller = new AbortController();
    function status(value: RenderState) {
      if (stopped || lastStatus === value) return;
      lastStatus = value;
      setState(value);
      current.current.onRenderState(value);
    }
    function suspend() { cancelAnimationFrame(frame); frame = 0; }
    function schedule() {
      if (frame || stopped || lost || !scene.current || !visible || document.hidden) return;
      frame = requestAnimationFrame(draw);
    }
    function draw(time: number) {
      frame = 0;
      if (!scene.current || lost || stopped || !visible || document.hidden) return;
      const { clock, seconds, selectedId, cameraId, angle } = current.current;
      const at = clock ? clockSeconds(clock, time) : seconds;
      const key = `${at}:${selectedId}:${cameraId}:${angle}`;
      try {
        if (key !== lastDraw) {
          const ballScreenX = scene.current.draw(at, cameraId, angle, selectedId, Boolean(clock));
          lastDraw = key;
          current.current.onPresented?.(at, ballScreenX);
        }
      } catch {
        lost = true;
        status("unavailable");
        return;
      }
      status("ready");
      if (clock && at < clock.endSeconds) schedule();
    }
    function resize() {
      const bounds = element.getBoundingClientRect();
      scene.current?.resize(bounds.width, bounds.height);
      lastDraw = "";
      schedule();
    }
    async function initialize() {
      requested = true;
      controller.abort();
      controller = new AbortController();
      const signal = controller.signal;
      scene.current?.dispose();
      scene.current = undefined;
      status("loading");
      try {
        const { createTouchlineScene } = await import("./touchlineScene");
        if (signal.aborted) return;
        const initialized = await createTouchlineScene(element, current.current.possession, signal, () => {
          lastDraw = "";
          schedule();
        });
        if (signal.aborted) { initialized.dispose(); return; }
        scene.current = initialized;
        resize();
      } catch {
        if (!signal.aborted) status("unavailable");
      }
    }
    function contextLost(event: Event) {
      event.preventDefault();
      lost = true;
      controller.abort();
      suspend();
      status("unavailable");
    }
    function contextRestored() {
      if (stopped) return;
      lost = false;
      requested = false;
      if (visible && !document.hidden) void initialize();
    }
    function visibility() {
      if (document.hidden) suspend();
      else if (visible && !requested) void initialize();
      else schedule();
    }
    const bounds = new ResizeObserver(resize);
    bounds.observe(element);
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (!visible) suspend();
      else if (!requested && !document.hidden) void initialize();
      else schedule();
    });
    intersection.observe(element);
    refresh.current = schedule;
    element.addEventListener("webglcontextlost", contextLost);
    element.addEventListener("webglcontextrestored", contextRestored);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      stopped = true;
      controller.abort();
      suspend();
      refresh.current = undefined;
      bounds.disconnect();
      intersection.disconnect();
      element.removeEventListener("webglcontextlost", contextLost);
      element.removeEventListener("webglcontextrestored", contextRestored);
      document.removeEventListener("visibilitychange", visibility);
      scene.current?.dispose(true);
      scene.current = undefined;
    };
  }, [clipId, lastFrame]);

  return <canvas ref={canvas} data-testid="touchline-film-canvas" data-render-state={state} aria-hidden="true"
    className={`absolute inset-0 size-full ${state === "ready" ? "opacity-100" : "pointer-events-none opacity-0"}`}
    onClick={event => {
      if (!props.onSelect || !scene.current || state !== "ready") return;
      const box = event.currentTarget.getBoundingClientRect();
      const id = scene.current.pick(event.clientX - box.left, event.clientY - box.top);
      if (id) props.onSelect(id);
    }} />;
}
