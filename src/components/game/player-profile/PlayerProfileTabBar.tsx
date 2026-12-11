"use client";
import type { PlayerProfileTab, PlayerProfileTabId } from "./playerProfilePresentation";

interface PlayerProfileTabBarProps {
  activeTab: PlayerProfileTabId;
  onChange: (tab: PlayerProfileTabId) => void;
  tabs: PlayerProfileTab[];
}

export function PlayerProfileTabBar({ activeTab, onChange, tabs }: PlayerProfileTabBarProps) {
  return (
    <div className="mb-5">
      <div
        className="grid rounded-full border border-[var(--border)] bg-[rgba(14,22,17,0.88)] p-1 backdrop-blur-md"
        style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
        role="tablist"
        aria-label="Player profile views"
      >
        {tabs.map((tab, index) => {
          const selected = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              id={`player-profile-tab-${tab.id}`}
              role="tab"
              aria-selected={selected}
              aria-controls={`player-profile-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(tab.id)}
              onKeyDown={(event) => {
                const next =
                  event.key === "ArrowRight"
                    ? (index + 1) % tabs.length
                    : event.key === "ArrowLeft"
                      ? (index - 1 + tabs.length) % tabs.length
                      : event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? tabs.length - 1
                          : null;
                if (next === null) return;
                event.preventDefault();
                onChange(tabs[next].id);
                document.getElementById(`player-profile-tab-${tabs[next].id}`)?.focus();
              }}
              className={`min-h-10 rounded-full px-3 text-xs font-bold transition-all sm:text-sm ${
                selected
                  ? "border border-[var(--border-active)] bg-[rgba(184,220,159,0.2)] text-white shadow-[0_0_16px_rgba(184,220,159,0.24)]"
                  : "border border-transparent text-[#9eb0a2] hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
