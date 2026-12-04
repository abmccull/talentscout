"use client";

import { useEffect, useRef } from "react";

/** D-pad up/down navigates the reader; left/right changes a selected shirt; A uses the focused control. */
export function useFieldworkController() {
  const surface = useRef<HTMLElement>(null);
  useEffect(() => {
    if (typeof navigator.getGamepads !== "function") return;
    let frame = 0;
    let previous = new Set<number>();
    function pads() {
      try { return Array.from(navigator.getGamepads()).filter((pad): pad is Gamepad => Boolean(pad?.connected)); }
      catch { return []; }
    }
    function handle(button: number) {
      const root = surface.current;
      if (!root || document.hidden || document.querySelector('[aria-modal="true"]')) return;
      const controls = Array.from(root.querySelectorAll<HTMLElement>(
        "button:enabled, select:enabled, textarea:enabled, input:enabled, summary, a[href]",
      )).filter(el => el.getClientRects().length > 0 && !el.closest("[inert]") && el.getAttribute("aria-disabled") !== "true");
      if (!controls.length) return;
      const active = document.activeElement;
      const index = controls.findIndex(el => el === active);
      if (index < 0) {
        controls[0].focus();
        return;
      }
      if (button === 0) {
        if (active instanceof HTMLSelectElement) controls[(index + 1) % controls.length].focus();
        else controls[index].click();
        return;
      }
      if ((button === 14 || button === 15) && active instanceof HTMLSelectElement) {
        const options = Array.from(active.options).filter(o => !o.disabled && !o.closest("optgroup:disabled"));
        if (!options.length) return;
        const selected = options.findIndex(o => o.selected);
        const next = Math.max(0, Math.min(options.length - 1, selected + (button === 14 ? -1 : 1)));
        if (next !== selected) {
          active.value = options[next].value;
          active.dispatchEvent(new Event("change", { bubbles: true }));
        }
        return;
      }
      const step = button === 12 || button === 14 ? -1 : 1;
      controls[(index + step + controls.length) % controls.length].focus();
    }
    function poll() {
      frame = 0;
      const pad = pads()[0];
      if (!pad) { previous.clear(); return; }
      const down = new Set([0,12,13,14,15].filter(i => pad.buttons[i]?.pressed));
      if ((pad.axes[1] ?? 0) < -0.65) down.add(12);
      if ((pad.axes[1] ?? 0) > 0.65) down.add(13);
      if ((pad.axes[0] ?? 0) < -0.65) down.add(14);
      if ((pad.axes[0] ?? 0) > 0.65) down.add(15);
      const edge = [...down].find(i => !previous.has(i));
      if (edge !== undefined) handle(edge);
      previous = down;
      frame = requestAnimationFrame(poll);
    }
    function connect() { if (!frame) frame = requestAnimationFrame(poll); }
    window.addEventListener("gamepadconnected", connect);
    if (pads().length) connect();
    return () => { cancelAnimationFrame(frame); window.removeEventListener("gamepadconnected", connect); };
  }, []);
  return surface;
}
