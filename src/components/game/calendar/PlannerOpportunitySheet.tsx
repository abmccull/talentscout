"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useDialogFocusTrap } from "@/lib/a11y/useDialogFocusTrap";

export const PLANNER_DESKTOP_QUERY = "(min-width: 64rem)";

interface PlannerOpportunitySheetProps {
  open: boolean;
  activityCount: number;
  selectedLabel?: string;
  onOpen: () => void;
  onClose: () => void;
  children: ReactNode;
}

export function PlannerOpportunitySheet({
  open,
  activityCount,
  selectedLabel,
  onOpen,
  onClose,
  children,
}: PlannerOpportunitySheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const media = window.matchMedia(PLANNER_DESKTOP_QUERY);
    const closeWhenDesktop = () => {
      if (media.matches) onClose();
    };
    closeWhenDesktop();
    media.addEventListener("change", closeWhenDesktop);
    return () => media.removeEventListener("change", closeWhenDesktop);
  }, [onClose, open]);

  useDialogFocusTrap(sheetRef, open, {
    onClose,
    initialFocusRef: closeRef,
  });

  // Keep the modal outside the Planner scene's stacking context while inheriting the layout's safe-area spacing.
  const layout = open && typeof document !== "undefined"
    ? document.getElementById("game-main")?.parentElement
    : null;

  const dragStartY = useRef<number | null>(null);

  return (
    <>
      <button
        type="button"
        data-testid="planner-mobile-opportunities-trigger"
        onClick={onOpen}
        aria-expanded={open}
        aria-controls="planner-mobile-opportunity-sheet"
        className="flex min-h-12 w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-left"
      >
        <span className="min-w-0 text-sm font-semibold text-[var(--foreground)] [overflow-wrap:anywhere]">
          {selectedLabel ? `Change ${selectedLabel}` : "Choose the next live call"}
        </span>
        <span className="max-w-full rounded border border-[var(--border)] px-2 py-0.5 text-meta text-quiet [overflow-wrap:anywhere]">
          {activityCount} live
        </span>
      </button>

      {layout && createPortal(
        <>
          <button
            type="button"
            className="fixed inset-0 z-40 cursor-default bg-black/60 backdrop-blur-[1px] lg:hidden"
            aria-label="Dismiss opportunity sheet backdrop"
            onClick={onClose}
            tabIndex={-1}
          />
          <div
            ref={sheetRef}
            id="planner-mobile-opportunity-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="planner-mobile-opportunity-sheet-title"
            className="fixed inset-x-[12px] bottom-[var(--game-mobile-nav-clearance,calc(5rem+var(--safe-bottom,env(safe-area-inset-bottom))))] z-50 flex max-h-[min(78dvh,calc(100dvh-var(--game-mobile-nav-clearance,calc(5rem+var(--safe-bottom,env(safe-area-inset-bottom))))-12px))] flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface-overlay)] shadow-[0_24px_70px_rgba(0,0,0,0.65)] lg:hidden"
          >
            <div
              className="shrink-0 border-b border-white/10 px-[12px] pb-2 pt-1.5"
              onTouchStart={(event) => {
                dragStartY.current = event.touches[0]?.clientY ?? null;
              }}
              onTouchEnd={(event) => {
                const startY = dragStartY.current;
                dragStartY.current = null;
                const endY = event.changedTouches[0]?.clientY;
                if (startY !== null && typeof endY === "number" && endY - startY >= 72) {
                  onClose();
                }
              }}
            >
              <div aria-hidden="true" className="mx-auto mb-1.5 h-1 w-10 rounded-full bg-white/20" />
              <div className="flex items-center justify-between gap-[12px]">
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <h2 id="planner-mobile-opportunity-sheet-title" className="text-sm font-semibold text-white">
                    Choose an opportunity
                  </h2>
                  <p className="text-meta text-quiet">{activityCount} available</p>
                </div>
                <button
                  type="button"
                  ref={closeRef}
                  onClick={onClose}
                  className="flex size-[44px] shrink-0 items-center justify-center rounded-lg text-quiet transition hover:bg-[var(--surface-interactive)] hover:text-[var(--foreground)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
                  aria-label="Close opportunity sheet"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="min-h-0 overflow-y-auto overscroll-contain px-[12px] pb-3 pt-2">
              {children}
            </div>
          </div>
        </>, layout
      )}
    </>
  );
}
