"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PitchAnimationType } from "@/engine/fieldwork/tacticalClips";
import {
  getPitchChoreography,
  sampleBall,
  sampleTrack,
} from "./pitchChoreography";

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
  focusPosition?: string;
  teammatePositions?: readonly [string, string];
  opponentPositions?: readonly [string, string];
  clipKey?: string;
  animationType?: PitchAnimationType;
  resolution?: 0 | 1;
  quiet?: boolean;
  smallSided?: boolean;
  onBeatChange?: (beat: 1 | 2 | 3) => void;
  onSelectParticipant?: (alias: number) => void;
  className?: string;
}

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

const CLIP_DURATION_MS = 2800;

/**
 * IsometricTacticalPitch — animated 3-beat Floodlit Tactical Atelier clip player.
 * Auto-plays a crisp 2.8s football sequence (1. Setup -> 2. Action -> 3. Result)
 * with Replay and 0.5x Slow-Mo controls, clear gold/sage/coral team separation,
 * on-pitch position labels for every involved player, and reduced-motion fallback.
 */
export function IsometricTacticalPitch({
  participants,
  phaseIndex,
  subjectLabel,
  focusPosition,
  teammatePositions = ["CM", "ST"],
  opponentPositions = ["CB", "LW"],
  clipKey,
  animationType = "throughBall",
  resolution = 0,
  quiet = false,
  smallSided = false,
  onBeatChange,
  onSelectParticipant,
  className,
}: IsometricTacticalPitchProps) {
  const [slowMo, setSlowMo] = useState(false);
  const [replayNonce, setReplayNonce] = useState(0);
  const [progress, setProgress] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const lastReportedBeat = useRef<1 | 2 | 3>(1);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(mq.matches);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);

  const effectiveKey = clipKey ?? `phase:${phaseIndex}:${animationType}:${resolution}`;

  useEffect(() => {
    if (reducedMotion || quiet) {
      setProgress(1);
      if (lastReportedBeat.current !== 3) {
        lastReportedBeat.current = 3;
        onBeatChange?.(3);
      }
      return;
    }

    let rafId = 0;
    const duration = slowMo ? CLIP_DURATION_MS * 2 : CLIP_DURATION_MS;
    const startTime = performance.now();
    setProgress(0);
    lastReportedBeat.current = 1;
    onBeatChange?.(1);

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const nextT = Math.min(1, elapsed / duration);
      setProgress(nextT);

      const beat: 1 | 2 | 3 = nextT < 0.35 ? 1 : nextT < 0.7 ? 2 : 3;
      if (beat !== lastReportedBeat.current) {
        lastReportedBeat.current = beat;
        onBeatChange?.(beat);
      }

      if (nextT < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [effectiveKey, replayNonce, slowMo, reducedMotion, quiet, onBeatChange]);

  const effectiveAnimationType: PitchAnimationType =
    focusPosition?.toUpperCase() === "GK" ? "keeperAction" : animationType;

  const choreography = useMemo(
    () => getPitchChoreography(effectiveAnimationType, resolution),
    [effectiveAnimationType, resolution],
  );

  const roles = useMemo(() => {
    const focusPin =
      participants.find((p) => p.isSubject)
      ?? participants.find((p) => p.isFocused)
      ?? participants[0];
    const teammates = participants
      .filter((p) => p !== focusPin && p.role !== "opponent")
      .slice(0, 2);
    const opponents = participants
      .filter((p) => p !== focusPin && p.role === "opponent")
      .slice(0, 2);
    return { focusPin, teammates, opponents };
  }, [participants]);

  const isQuietGk = quiet && focusPosition?.toUpperCase() === "GK";
  const focusPos = quiet
    ? (isQuietGk ? { x: 92, y: 192 } : { x: 162, y: 148 })
    : sampleTrack(choreography.focus, progress);
  const tm0Pos = quiet
    ? (isQuietGk ? { x: 142, y: 174 } : { x: 218, y: 118 })
    : sampleTrack(choreography.teammates[0], progress);
  const tm1Pos = quiet
    ? (isQuietGk ? { x: 158, y: 202 } : { x: 124, y: 184 })
    : sampleTrack(choreography.teammates[1], progress);
  const opp0Pos = quiet
    ? { x: 236, y: 116 }
    : sampleTrack(choreography.opponents[0], progress);
  const opp1Pos = quiet
    ? { x: 208, y: 156 }
    : sampleTrack(choreography.opponents[1], progress);
  const ballPos = quiet
    ? { x: 226, y: 126, groundY: 126, elevation: 0 }
    : sampleBall(choreography.ball, progress);

  // Full ball trajectory SVG path (faint guide + solid travelled portion)
  const ballTrailD = useMemo(() => {
    if (quiet) return "";
    const steps = 16;
    const pts: string[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const s = sampleBall(choreography.ball, (i / steps) * Math.max(0.02, progress));
      pts.push(`${i === 0 ? "M" : "L"} ${s.x.toFixed(1)} ${s.y.toFixed(1)}`);
    }
    return pts.join(" ");
  }, [choreography.ball, progress, quiet]);

  const focusTrailD = useMemo(() => {
    if (quiet) return "";
    const [p0, p1, p2] = choreography.focus.points;
    if (progress < 0.35) {
      return `M ${p0.x} ${p0.y} L ${focusPos.x.toFixed(1)} ${focusPos.y.toFixed(1)}`;
    }
    if (progress < 0.7) {
      return `M ${p0.x} ${p0.y} L ${p1.x} ${p1.y} L ${focusPos.x.toFixed(1)} ${focusPos.y.toFixed(1)}`;
    }
    return `M ${p0.x} ${p0.y} L ${p1.x} ${p1.y} L ${p2.x} ${p2.y} L ${focusPos.x.toFixed(1)} ${focusPos.y.toFixed(1)}`;
  }, [choreography.focus.points, focusPos.x, focusPos.y, progress, quiet]);

  const rawCallout = subjectLabel ?? roles.focusPin?.label ?? "MATCH FOCUS";
  const baseName = rawCallout.split("·")[0]?.trim() || rawCallout;
  const surname = baseName.split(" ").slice(-1)[0] ?? baseName;
  const focusPosBadge = (focusPosition ?? roles.focusPin?.positionTag ?? "").toUpperCase();
  const hudFocusLabel = quiet
    ? (subjectLabel ? `${surname.toUpperCase()} · OFF BALL` : "QUIET SPELL")
    : focusPosBadge
      ? `${surname.toUpperCase()} · ${focusPosBadge}`
      : baseName.toUpperCase();

  const currentBeat: 1 | 2 | 3 = progress < 0.35 ? 1 : progress < 0.7 ? 2 : 3;
  const beatLabel = quiet
    ? "QUIET SPELL"
    : currentBeat === 1 ? "1 · SETUP" : currentBeat === 2 ? "2 · ACTION" : "3 · RESULT";
  const finished = progress >= 0.99;

  return (
    <div
      className={cn(
        "relative w-full overflow-hidden rounded-2xl border border-[var(--border)] bg-[#0b130e] shadow-[0_18px_42px_rgba(0,0,0,0.45)]",
        className,
      )}
      data-testid="isometric-tactical-pitch"
    >
      <svg
        viewBox="0 8 390 240"
        className="block h-auto w-full select-none"
        role="img"
        aria-label={`Animated tactical replay${subjectLabel ? ` featuring ${subjectLabel}` : ""}`}
      >
        <defs>
          <linearGradient id="iso-turf" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#17301e" />
            <stop offset="50%" stopColor="#1e3c27" />
            <stop offset="100%" stopColor="#112418" />
          </linearGradient>
          <linearGradient id="iso-floodlight" x1="0" y1="0" x2="0.65" y2="0.72">
            <stop offset="0%" stopColor="#e8f6df" stopOpacity="0.2" />
            <stop offset="45%" stopColor="#b8dc9f" stopOpacity="0.05" />
            <stop offset="100%" stopColor="#0b130e" stopOpacity="0" />
          </linearGradient>
          <radialGradient id="iso-gold-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#e4c686" stopOpacity="0.55" />
            <stop offset="55%" stopColor="#e4c686" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#e4c686" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="iso-sage-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#b8dc9f" stopOpacity="0.42" />
            <stop offset="60%" stopColor="#b8dc9f" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#b8dc9f" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="iso-red-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f07b7b" stopOpacity="0.42" />
            <stop offset="60%" stopColor="#f07b7b" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#f07b7b" stopOpacity="0" />
          </radialGradient>
          <clipPath id="iso-pitch-clip">
            <polygon points="204,14 384,92 186,244 6,154" />
          </clipPath>
        </defs>

        {/* Stadium night surround */}
        <rect width="390" height="256" fill="#09100c" />

        {/* Isometric turf / small-sided court base */}
        <polygon points="204,14 384,92 186,244 6,154" fill="url(#iso-turf)" />
        <g clipPath="url(#iso-pitch-clip)">
          {!smallSided &&
            [0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
              <polygon
                key={idx}
                points={`${-30 + idx * 52},0 ${-4 + idx * 52},0 ${156 + idx * 52},265 ${130 + idx * 52},265`}
                fill="#b8dc9f"
                fillOpacity={idx % 2 === 0 ? "0.045" : "0.012"}
              />
            ))}
          {/* Tactical lane / contested zone highlight */}
          {!quiet && choreography.zonePolygon && (
            <polygon
              points={choreography.zonePolygon}
              fill="#e4c686"
              fillOpacity={currentBeat >= 2 ? "0.1" : "0.04"}
              stroke="#e4c686"
              strokeOpacity="0.22"
              strokeWidth="0.9"
              strokeDasharray="3 3"
            />
          )}
        </g>

        {/* Crisp isometric pitch markings */}
        <g fill="none" stroke="#c8dfbe" strokeOpacity="0.36" strokeWidth="1.2">
          <polygon points="204,14 384,92 186,244 6,154" />
          <line x1="105" y1="84" x2="285" y2="168" />
          <ellipse cx="195" cy="126" rx={smallSided ? 26 : 34} ry={smallSided ? 16 : 21} transform="rotate(-14 195 126)" />
          <circle cx="195" cy="126" r="2.2" fill="#c8dfbe" fillOpacity="0.55" stroke="none" />
          {!smallSided && (
            <>
              {/* Top-right penalty box */}
              <polygon points="248,34 344,75 306,105 210,63" />
              {/* Bottom-left penalty box */}
              <polygon points="46,174 142,222 180,193 84,145" />
            </>
          )}
          {/* Wireframe top-right goal */}
          <path d="M294,45 L328,59 L328,45 L294,31 Z" stroke="#e4efe0" strokeOpacity="0.48" strokeWidth="1" />
          <path d="M294,45 L286,51 M328,59 L320,65" stroke="#e4efe0" strokeOpacity="0.28" />
          {/* Wireframe bottom-left goal */}
          <path d="M56,186 L94,206 L94,190 L56,170 Z" stroke="#e4efe0" strokeOpacity="0.48" strokeWidth="1" />
          <path d="M56,186 L46,193 M94,206 L84,213" stroke="#e4efe0" strokeOpacity="0.28" />
        </g>

        {/* Soft diagonal stadium floodlight beam */}
        <polygon points="0,0 165,0 245,180 0,138" fill="url(#iso-floodlight)" />

        {/* Sprint trail for focus prospect */}
        {focusTrailD && (
          <path
            d={focusTrailD}
            fill="none"
            stroke="#e4c686"
            strokeOpacity="0.45"
            strokeWidth="2"
            strokeDasharray="3 3"
            strokeLinecap="round"
          />
        )}

        {/* Animated ball trajectory ribbon */}
        {ballTrailD && (
          <path
            d={ballTrailD}
            fill="none"
            stroke="#f6f9f0"
            strokeOpacity="0.72"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Coral-Red Opponent Markers with Position Badges */}
        {[
          { pos: opp0Pos, pin: roles.opponents[0], posTag: opponentPositions[0] },
          { pos: opp1Pos, pin: roles.opponents[1], posTag: opponentPositions[1] },
        ].map((opp, idx) => (
          <g key={`opp-${idx}`}>
            <circle cx={opp.pos.x} cy={opp.pos.y} r="17" fill="url(#iso-red-glow)" />
            <circle
              cx={opp.pos.x}
              cy={opp.pos.y}
              r="11.5"
              fill="#231214"
              stroke="#f07b7b"
              strokeWidth="1.6"
            />
            <text
              x={opp.pos.x}
              y={opp.pos.y + 3.2}
              textAnchor="middle"
              fontSize="8.2"
              fontWeight="900"
              fill="#ffd6d6"
            >
              {opp.posTag}
            </text>
          </g>
        ))}

        {/* Sage Green Teammate Pins with Position Badges (tappable to shift focus!) */}
        {[
          { pos: tm0Pos, pin: roles.teammates[0], posTag: teammatePositions[0] },
          { pos: tm1Pos, pin: roles.teammates[1], posTag: teammatePositions[1] },
        ].map((tm, idx) => {
          const clickable = Boolean(tm.pin && onSelectParticipant);
          return (
            <g
              key={`tm-${idx}`}
              className={clickable ? "cursor-pointer" : undefined}
              onClick={
                clickable && tm.pin
                  ? () => onSelectParticipant!(tm.pin!.alias)
                  : undefined
              }
            >
              <circle cx={tm.pos.x} cy={tm.pos.y} r="19" fill="url(#iso-sage-glow)" />
              <circle
                cx={tm.pos.x}
                cy={tm.pos.y}
                r="12"
                fill="#112016"
                stroke="#b8dc9f"
                strokeWidth={tm.pin?.isFocused ? "2.2" : "1.6"}
              />
              <text
                x={tm.pos.x}
                y={tm.pos.y + 3.2}
                textAnchor="middle"
                fontSize="8.2"
                fontWeight="900"
                fill="#def4cf"
              >
                {tm.posTag}
              </text>
            </g>
          );
        })}

        {/* Gold Focus Prospect Pin with Concentric Radar Halo & Position Tag */}
        <g>
          <circle cx={focusPos.x} cy={focusPos.y} r="28" fill="url(#iso-gold-glow)" />
          <circle
            cx={focusPos.x}
            cy={focusPos.y}
            r="20.5"
            fill="none"
            stroke="#e4c686"
            strokeOpacity="0.38"
            strokeWidth="1"
          />
          <circle
            cx={focusPos.x}
            cy={focusPos.y}
            r="14.5"
            fill="#17140b"
            stroke="#e4c686"
            strokeWidth="2.4"
          />
          <text
            x={focusPos.x}
            y={focusPos.y + 3.4}
            textAnchor="middle"
            fontSize={focusPosBadge.length > 2 ? "8.2" : "9.2"}
            fontWeight="900"
            letterSpacing="0.02em"
            fill="#f7dfa0"
          >
            {focusPosBadge || roles.focusPin?.shirtNumber || "★"}
          </text>
        </g>

        {/* Animated Football (with ground shadow for lofted crosses/shots!) */}
        <g>
          {ballPos.elevation > 1 && (
            <ellipse
              cx={ballPos.x}
              cy={ballPos.groundY + 2}
              rx={Math.max(2.5, 5 - ballPos.elevation * 0.06)}
              ry={Math.max(1.5, 2.5 - ballPos.elevation * 0.03)}
              fill="#000000"
              fillOpacity="0.45"
            />
          )}
          <circle
            cx={ballPos.x}
            cy={ballPos.y}
            r={ballPos.elevation > 6 ? 5.6 : 4.6}
            fill="#ffffff"
            stroke="#101812"
            strokeWidth="1.2"
          />
          <circle cx={ballPos.x - 1} cy={ballPos.y - 1} r="1.4" fill="#d9e8cf" />
        </g>
      </svg>

      {/* Top HUD Bar: Kit Legend Left + Focus Prospect Name & Position Right (Zero Pitch Overlap!) */}
      <div className="pointer-events-none absolute inset-x-2.5 top-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 rounded-full border border-white/10 bg-[#0b130e]/85 px-2.5 py-0.5 text-[0.6875rem] font-bold backdrop-blur-md">
          {smallSided && (
            <span className="rounded bg-white/10 px-1 text-[0.625rem] font-extrabold text-[#d6e4d9]">
              5v5
            </span>
          )}
          <span className="inline-flex items-center gap-1 text-[#f0d39a]">
            <span className="h-2 w-2 rounded-full bg-[#e4c686]" aria-hidden="true" />
            Focus
          </span>
          <span className="inline-flex items-center gap-1 text-[#b8dc9f]">
            <span className="h-2 w-2 rounded-full bg-[#b8dc9f]" aria-hidden="true" />
            Mate
          </span>
          <span className="inline-flex items-center gap-1 text-[#f49b9b]">
            <span className="h-2 w-2 rounded-full bg-[#f07b7b]" aria-hidden="true" />
            Opp
          </span>
        </div>

        <span className="max-w-[52%] truncate rounded-full border border-[var(--accent)]/55 bg-[#0e1711]/90 px-2.5 py-0.5 text-[0.6875rem] font-extrabold tracking-[0.06em] text-[#f7e7bc] backdrop-blur-md">
          {hudFocusLabel}
        </span>
      </div>

      {/* Bottom Overlay Bar: Live Beat Indicator + Slow-Mo & Replay Controls */}
      <div className="absolute inset-x-2.5 bottom-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/40 bg-[#0b130e]/88 px-2.5 py-1 text-[0.6875rem] font-extrabold tracking-[0.1em] text-[#f0d39a] backdrop-blur-md">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              quiet ? "bg-zinc-400" : finished ? "bg-[var(--primary)]" : "animate-pulse bg-[var(--accent)]"
            }`}
            aria-hidden="true"
          />
          {beatLabel}
        </span>

        {!quiet && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-pressed={slowMo}
              onClick={() => {
                setSlowMo((prev) => !prev);
                setReplayNonce((n) => n + 1);
              }}
              className={`inline-flex min-h-8 items-center rounded-full border px-2.5 text-[0.6875rem] font-bold backdrop-blur-md transition ${
                slowMo
                  ? "border-[var(--accent)] bg-[var(--accent)]/20 text-[#f5dba1]"
                  : "border-white/15 bg-[#0b130e]/85 text-[#c8d5cb] hover:text-white"
              }`}
            >
              0.5×
            </button>
            <button
              type="button"
              onClick={() => setReplayNonce((n) => n + 1)}
              aria-label="Replay passage clip"
              className={`inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 text-[0.6875rem] font-bold backdrop-blur-md transition ${
                finished
                  ? "border-[var(--primary)]/60 bg-[var(--primary)]/18 text-[var(--primary)] hover:bg-[var(--primary)]/28"
                  : "border-white/15 bg-[#0b130e]/85 text-[#c8d5cb] hover:text-white"
              }`}
            >
              <RotateCcw size={12} aria-hidden="true" />
              Replay
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
