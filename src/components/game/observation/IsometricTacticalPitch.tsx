"use client";

import { useMemo } from "react";
import { cn } from "@/lib/utils";

export interface PitchParticipantPin {
  alias: number;
  label: string;
  shirtNumber: string;
  positionTag?: string;
  isSubject: boolean;
  isFocused: boolean;
  role: "focus" | "teammate" | "opponent";
}

interface IsometricTacticalPitchProps {
  participants: PitchParticipantPin[];
  phaseIndex: number;
  subjectLabel?: string;
  onSelectParticipant?: (alias: number) => void;
  className?: string;
}

const PIN_SLOTS = {
  focus: [
    { x: 146, y: 158 },
    { x: 184, y: 144 },
    { x: 162, y: 170 },
  ],
  teammates: [
    [
      { x: 298, y: 118 },
      { x: 244, y: 204 },
      { x: 256, y: 74 },
    ],
    [
      { x: 286, y: 128 },
      { x: 128, y: 206 },
      { x: 266, y: 76 },
    ],
    [
      { x: 300, y: 138 },
      { x: 224, y: 212 },
      { x: 252, y: 78 },
    ],
  ],
  opponents: [
    [
      { x: 76, y: 176 },
      { x: 226, y: 84 },
      { x: 312, y: 184 },
    ],
    [
      { x: 112, y: 124 },
      { x: 246, y: 172 },
      { x: 318, y: 138 },
    ],
    [
      { x: 96, y: 166 },
      { x: 236, y: 102 },
      { x: 298, y: 196 },
    ],
  ],
} as const;

export function extractShirtNumber(label: string, fallbackIndex: number): string {
  const hashMatch = label.match(/#(\d{1,2})\b/);
  if (hashMatch?.[1]) return hashMatch[1];
  const numMatch = label.match(/\b(?:No\.?\s*|number\s*)(\d{1,2})\b/i);
  if (numMatch?.[1]) return numMatch[1];
  const trailing = label.match(/\b(\d{1,2})\b/);
  if (trailing?.[1]) return trailing[1];
  const defaults = ["7", "9", "4", "10", "8", "6"];
  return defaults[fallbackIndex % defaults.length]!;
}

/**
 * IsometricTacticalPitch — signature Floodlit Tactical Atelier interactive pitch.
 * Renders a perspective dark-emerald striped pitch under subtle floodlight beams,
 * glowing gold/sage jersey pins, dashed amber passing vectors, and floating callout.
 */
export function IsometricTacticalPitch({
  participants,
  phaseIndex,
  subjectLabel,
  onSelectParticipant,
  className,
}: IsometricTacticalPitchProps) {
  const layout = useMemo(() => {
    const slotVariant = Math.abs(phaseIndex) % 3;
    const focusPin =
      participants.find((p) => p.isSubject)
      ?? participants.find((p) => p.isFocused)
      ?? participants[0];
    const teammates = participants
      .filter((p) => p !== focusPin && p.role !== "opponent")
      .slice(0, 3);
    const opponents = participants
      .filter((p) => p !== focusPin && p.role === "opponent")
      .slice(0, 3);

    const focusCoord = PIN_SLOTS.focus[slotVariant]!;
    const tmCoords = PIN_SLOTS.teammates[slotVariant]!;
    const oppCoords = PIN_SLOTS.opponents[slotVariant]!;

    return {
      focus: focusPin ? { pin: focusPin, ...focusCoord } : null,
      teammates: teammates.map((pin, idx) => ({
        pin,
        ...(tmCoords[idx % tmCoords.length]!),
      })),
      opponents: (opponents.length > 0
        ? opponents.map((pin, idx) => ({ pin, ...(oppCoords[idx % oppCoords.length]!) }))
        : oppCoords.map((coord, idx) => ({ pin: null, key: `opp-${idx}`, ...coord }))),
    };
  }, [participants, phaseIndex]);

  const rawCallout = subjectLabel ?? layout.focus?.pin.label ?? "MATCH FOCUS";
  const shortName = rawCallout.split("·")[0]?.trim() || rawCallout;
  const calloutText = (
    layout.focus ? `#${layout.focus.pin.shirtNumber} · ${shortName}` : shortName
  ).toUpperCase();

  return (
    <div
      className={cn(
        "relative w-full overflow-hidden rounded-2xl border border-[var(--border)] bg-[#0b130e] shadow-[0_18px_42px_rgba(0,0,0,0.45)]",
        className,
      )}
      data-testid="isometric-tactical-pitch"
    >
      <svg
        viewBox="0 0 390 272"
        className="block h-auto w-full select-none"
        role="img"
        aria-label={`Interactive tactical pitch view${subjectLabel ? ` focusing on ${subjectLabel}` : ""}`}
      >
        <defs>
          <linearGradient id="iso-turf" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#17301e" />
            <stop offset="50%" stopColor="#1e3c27" />
            <stop offset="100%" stopColor="#112418" />
          </linearGradient>
          <linearGradient id="iso-floodlight" x1="0" y1="0" x2="0.65" y2="0.72">
            <stop offset="0%" stopColor="#e8f6df" stopOpacity="0.22" />
            <stop offset="45%" stopColor="#b8dc9f" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#0b130e" stopOpacity="0" />
          </linearGradient>
          <radialGradient id="iso-gold-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#e4c686" stopOpacity="0.52" />
            <stop offset="55%" stopColor="#e4c686" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#e4c686" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="iso-sage-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#b8dc9f" stopOpacity="0.46" />
            <stop offset="60%" stopColor="#b8dc9f" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#b8dc9f" stopOpacity="0" />
          </radialGradient>
          <clipPath id="iso-pitch-clip">
            <polygon points="204,16 384,96 186,258 6,162" />
          </clipPath>
          <marker id="iso-arrow-gold" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#e4c686" />
          </marker>
          <marker id="iso-arrow-muted" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M 1 2 L 8 5 L 1 8 z" fill="#7c8f83" fillOpacity="0.75" />
          </marker>
        </defs>

        {/* Stadium night surround */}
        <rect width="390" height="272" fill="#09100c" />

        {/* Isometric turf base + mowed stripes */}
        <polygon points="204,16 384,96 186,258 6,162" fill="url(#iso-turf)" />
        <g clipPath="url(#iso-pitch-clip)">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
            <polygon
              key={idx}
              points={`${-30 + idx * 52},0 ${-4 + idx * 52},0 ${156 + idx * 52},280 ${130 + idx * 52},280`}
              fill="#b8dc9f"
              fillOpacity={idx % 2 === 0 ? "0.045" : "0.012"}
            />
          ))}
        </g>

        {/* Crisp isometric pitch markings */}
        <g fill="none" stroke="#c8dfbe" strokeOpacity="0.38" strokeWidth="1.2">
          {/* Outer touchline */}
          <polygon points="204,16 384,96 186,258 6,162" />
          {/* Halfway line */}
          <line x1="105" y1="89" x2="285" y2="177" />
          {/* Isometric center circle */}
          <ellipse cx="195" cy="133" rx="34" ry="22" transform="rotate(-14 195 133)" />
          <circle cx="195" cy="133" r="2.2" fill="#c8dfbe" fillOpacity="0.55" stroke="none" />
          {/* Top-right penalty box */}
          <polygon points="248,36 344,79 306,110 210,67" />
          {/* Bottom-left penalty box */}
          <polygon points="46,184 142,235 180,204 84,153" />
          {/* Wireframe top-right goal */}
          <path d="M294,47 L328,62 L328,48 L294,33 Z" stroke="#e4efe0" strokeOpacity="0.46" strokeWidth="1" />
          <path d="M294,47 L286,53 M328,62 L320,68" stroke="#e4efe0" strokeOpacity="0.28" />
          {/* Wireframe bottom-left goal */}
          <path d="M56,196 L94,217 L94,200 L56,179 Z" stroke="#e4efe0" strokeOpacity="0.5" strokeWidth="1" />
          <path d="M56,196 L46,204 M94,217 L84,225" stroke="#e4efe0" strokeOpacity="0.3" />
        </g>

        {/* Soft diagonal stadium floodlight beam */}
        <polygon points="0,0 165,0 245,190 0,145" fill="url(#iso-floodlight)" />

        {/* Dashed passing vectors from focal pin to teammates */}
        {layout.focus &&
          layout.teammates.map((tm, idx) => {
            const fx = layout.focus!.x;
            const fy = layout.focus!.y;
            const mx = (fx + tm.x) / 2;
            const my = (fy + tm.y) / 2 - (idx === 0 ? 18 : -8);
            return (
              <path
                key={`pass-${tm.pin.alias}`}
                d={`M ${fx} ${fy} Q ${mx} ${my} ${tm.x - 14} ${tm.y}`}
                fill="none"
                stroke="#e4c686"
                strokeWidth="1.6"
                strokeDasharray="4 4"
                strokeOpacity={idx === 0 ? "0.9" : "0.55"}
                markerEnd={idx === 0 ? "url(#iso-arrow-gold)" : undefined}
              />
            );
          })}

        {/* Opponent silhouettes + pressing cues */}
        {layout.opponents.map((opp, idx) => (
          <g key={opp.pin ? `opp-${opp.pin.alias}` : `opp-placeholder-${idx}`} opacity="0.72">
            {layout.focus && idx === 0 && (
              <line
                x1={opp.x + 12}
                y1={opp.y - 3}
                x2={layout.focus.x - 24}
                y2={layout.focus.y + 4}
                stroke="#8ca193"
                strokeWidth="1.2"
                strokeOpacity="0.65"
                markerEnd="url(#iso-arrow-muted)"
              />
            )}
            <ellipse cx={opp.x} cy={opp.y + 8} rx="9" ry="4" fill="#060b08" fillOpacity="0.6" />
            <circle cx={opp.x} cy={opp.y - 4} r="4.2" fill="#6f8075" stroke="#9ab0a2" strokeWidth="0.9" />
            <path
              d={`M ${opp.x - 7} ${opp.y + 7} C ${opp.x - 6} ${opp.y + 1}, ${opp.x + 6} ${opp.y + 1}, ${opp.x + 7} ${opp.y + 7} Z`}
              fill="#46544b"
              stroke="#8aa092"
              strokeWidth="0.9"
            />
          </g>
        ))}

        {/* Glowing sage teammate jersey pins */}
        {layout.teammates.map((tm) => {
          const isSelectedFocus = tm.pin.isFocused;
          return (
            <g
              key={tm.pin.alias}
              onClick={() => onSelectParticipant?.(tm.pin.alias)}
              className={onSelectParticipant ? "cursor-pointer" : undefined}
            >
              <circle cx={tm.x} cy={tm.y} r="28" fill="url(#iso-sage-glow)" />
              <circle
                cx={tm.x}
                cy={tm.y}
                r="14.5"
                fill="#142319"
                stroke={isSelectedFocus ? "#e4c686" : "#b8dc9f"}
                strokeWidth={isSelectedFocus ? "2.4" : "1.8"}
              />
              {/* Minimal jersey silhouette */}
              <path
                d={`M ${tm.x - 6} ${tm.y - 5} L ${tm.x - 9} ${tm.y - 1} L ${tm.x - 6} ${tm.y + 1} L ${tm.x - 5} ${tm.y + 7} L ${tm.x + 5} ${tm.y + 7} L ${tm.x + 6} ${tm.y + 1} L ${tm.x + 9} ${tm.y - 1} L ${tm.x + 6} ${tm.y - 5} L ${tm.x + 2.5} ${tm.y - 6.5} Q ${tm.x} ${tm.y - 3.5} ${tm.x - 2.5} ${tm.y - 6.5} Z`}
                fill="#b8dc9f"
              />
              <text
                x={tm.x}
                y={tm.y + 3.8}
                textAnchor="middle"
                fontSize="8.5"
                fontWeight="800"
                fill="#0e1711"
              >
                {tm.pin.shirtNumber}
              </text>
            </g>
          );
        })}

        {/* Hero glowing gold focal jersey pin + concentric radar rings + floating callout */}
        {layout.focus && (
          <g
            onClick={() => onSelectParticipant?.(layout.focus!.pin.alias)}
            className={onSelectParticipant ? "cursor-pointer" : undefined}
          >
            {/* Concentric ground radar rings */}
            <ellipse
              cx={layout.focus.x}
              cy={layout.focus.y + 10}
              rx="34"
              ry="17"
              fill="none"
              stroke="#e4c686"
              strokeOpacity="0.28"
              strokeWidth="1.2"
            />
            <ellipse
              cx={layout.focus.x}
              cy={layout.focus.y + 10}
              rx="22"
              ry="11"
              fill="url(#iso-gold-glow)"
              stroke="#e4c686"
              strokeOpacity="0.58"
              strokeWidth="1.3"
            />
            {/* Outer glowing pin halo */}
            <circle cx={layout.focus.x} cy={layout.focus.y - 2} r="32" fill="url(#iso-gold-glow)" />
            <circle
              cx={layout.focus.x}
              cy={layout.focus.y - 2}
              r="18"
              fill="#191f17"
              stroke="#e4c686"
              strokeWidth="2.4"
            />
            {/* Gold jersey emblem */}
            <path
              d={`M ${layout.focus.x - 7.5} ${layout.focus.y - 8} L ${layout.focus.x - 11} ${layout.focus.y - 3} L ${layout.focus.x - 7.5} ${layout.focus.y - 0.5} L ${layout.focus.x - 6.5} ${layout.focus.y + 7} L ${layout.focus.x + 6.5} ${layout.focus.y + 7} L ${layout.focus.x + 7.5} ${layout.focus.y - 0.5} L ${layout.focus.x + 11} ${layout.focus.y - 3} L ${layout.focus.x + 7.5} ${layout.focus.y - 8} L ${layout.focus.x + 3} ${layout.focus.y - 9.8} Q ${layout.focus.x} ${layout.focus.y - 6} ${layout.focus.x - 3} ${layout.focus.y - 9.8} Z`}
              fill="#e4c686"
            />
            <text
              x={layout.focus.x}
              y={layout.focus.y + 2.5}
              textAnchor="middle"
              fontSize="10"
              fontWeight="900"
              fill="#14110a"
            >
              {layout.focus.pin.shirtNumber}
            </text>

            {/* Connector stem + floating dark glass callout pill */}
            <line
              x1={layout.focus.x}
              y1={layout.focus.y - 21}
              x2={layout.focus.x}
              y2={layout.focus.y - 36}
              stroke="#e4c686"
              strokeWidth="1.4"
              strokeOpacity="0.8"
            />
            <g transform={`translate(${Math.max(12, Math.min(200, layout.focus.x - 86))}, ${Math.max(12, layout.focus.y - 64)})`}>
              <rect
                width="172"
                height="28"
                rx="10"
                fill="#111a14"
                fillOpacity="0.92"
                stroke="#e4c686"
                strokeOpacity="0.72"
                strokeWidth="1.2"
              />
              <text
                x="86"
                y="17.5"
                textAnchor="middle"
                fontSize="10.2"
                fontWeight="800"
                letterSpacing="0.06em"
                fill="#f5f8f2"
              >
                {calloutText.length > 22 ? `${calloutText.slice(0, 21)}…` : calloutText}
              </text>
            </g>
          </g>
        )}
      </svg>
    </div>
  );
}
