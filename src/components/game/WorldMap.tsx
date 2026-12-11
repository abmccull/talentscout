"use client";

import * as React from "react";
import {
  getCountryMapDefinition,
  getCountryMapPosition,
  isCompactCountryMapMarker,
} from "@/engine/world/mapCountryRegistry";
import { WORLD_TERMS } from "@/components/game/worldTerminology";

// =============================================================================
// TYPES
// =============================================================================

export interface WorldMapProps {
  /** All country keys that exist in the game world. */
  countries: string[];
  /** Familiarity level per country key, 0–100. */
  familiarityLevels?: Record<string, number>;
  /** Regional knowledge level per country key, 0–100 (F13). */
  knowledgeLevels?: Record<string, number>;
  /** The scout's current country key. */
  currentLocation?: string;
  /** Countries with active scouting assignments. */
  activeAssignments?: string[];
  /** Active travel booking destination (for flight path). */
  travelDestination?: string;
  /** Called when the user clicks a country marker. Returns SVG coords for popup positioning. */
  onCountryClick?: (country: string, svgX: number, svgY: number) => void;
  /** Forwarded ref for the SVG element (used for coordinate conversion). */
  svgRef?: React.RefObject<SVGSVGElement | null>;
}

// =============================================================================
// 5-TIER COLOR SYSTEM
// =============================================================================

interface TierColors {
  core: string;
  glow: string;
  label: string;
}

function getTierColors(familiarity: number): TierColors {
  if (familiarity >= 80) return { core: "#7bc18f", glow: "#b8dc9f", label: "Master" };
  if (familiarity >= 50) return { core: "#5c9e8d", glow: "#98d6c2", label: "Expert" };
  if (familiarity >= 25) return { core: "#c8a15c", glow: "#e4c686", label: "Familiar" };
  if (familiarity >= 1)  return { core: "#8ca092", glow: "#b8dc9f", label: "Novice" };
  return { core: "#53695b", glow: "#84a38f", label: "Unknown" };
}

// =============================================================================
// GRADIENT DEFINITIONS
// =============================================================================

function GradientDefs() {
  return (
    <defs>
      <filter id="marker-glow" x="-60%" y="-60%" width="220%" height="220%">
        <feGaussianBlur stdDeviation="2.6" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <radialGradient id="world-emerald-bloom" cx="48%" cy="38%" r="60%">
        <stop offset="0%" stopColor="#3c7856" stopOpacity="0.34" />
        <stop offset="58%" stopColor="#163023" stopOpacity="0.24" />
        <stop offset="100%" stopColor="#08110c" stopOpacity="0.72" />
      </radialGradient>
      <radialGradient id="world-beacon-gold" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#e4c686" stopOpacity="0.52" />
        <stop offset="55%" stopColor="#e4c686" stopOpacity="0.14" />
        <stop offset="100%" stopColor="#e4c686" stopOpacity="0" />
      </radialGradient>
    </defs>
  );
}

function knowledgeBandLabel(knowledgeLevel: number): string {
  if (knowledgeLevel >= 75) return "4";
  if (knowledgeLevel >= 50) return "3";
  if (knowledgeLevel >= 25) return "2";
  return "1";
}

// =============================================================================
// FAMILIARITY ARC
// =============================================================================

function FamiliarityArc({
  cx,
  cy,
  r,
  familiarity,
  color,
}: {
  cx: number;
  cy: number;
  r: number;
  familiarity: number;
  color: string;
}) {
  if (familiarity <= 0) return null;
  const circumference = 2 * Math.PI * r;
  const dashLen = (familiarity / 100) * circumference;
  return (
    <circle
      cx={cx}
      cy={cy}
      r={r}
      fill="none"
      stroke={color}
      strokeWidth={2.5}
      strokeDasharray={`${dashLen} ${circumference - dashLen}`}
      strokeDashoffset={circumference * 0.25}
      strokeLinecap="round"
      style={{ transition: "stroke-dasharray 400ms ease" }}
    />
  );
}

// =============================================================================
// CURRENT LOCATION — luminous concentric gold radar rings
// =============================================================================

function CurrentLocationRing({ cx, cy }: { cx: number; cy: number }) {
  return (
    <g aria-hidden="true">
      <circle cx={cx} cy={cy} r={30} fill="url(#world-beacon-gold)" />
      <circle cx={cx} cy={cy} r={24} fill="none" stroke="#e4c686" strokeWidth={0.9} opacity={0.35} />
      <circle cx={cx} cy={cy} r={16} fill="none" stroke="#e4c686" strokeWidth={1.6} opacity={0.85} />
    </g>
  );
}

// =============================================================================
// FLIGHT PATH (active booking)
// =============================================================================

function FlightPath({
  fromKey,
  toKey,
}: {
  fromKey: string;
  toKey: string;
}) {
  const from = getCountryMapPosition(fromKey);
  const to = getCountryMapPosition(toKey);
  if (!from || !to) return null;

  // Quadratic bezier control point — arc above midpoint
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2 - 42;
  const pathD = `M ${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}`;

  return (
    <g>
      <path
        d={pathD}
        fill="none"
        stroke="#e4c686"
        strokeWidth={1.8}
        strokeDasharray="5 4"
        opacity={0.85}
      />
      <circle cx={to.x} cy={to.y} r={4} fill="#e4c686" />
    </g>
  );
}

// =============================================================================
// COUNTRY MARKER — beacon-style
// =============================================================================

interface CountryMarkerProps {
  countryKey: string;
  familiarity: number;
  /** Regional knowledge level 0–100 (F13). */
  knowledgeLevel: number;
  isCurrent: boolean;
  hasActiveAssignment: boolean;
  delay: number;
  onClick?: () => void;
}

function CountryMarker({
  countryKey,
  familiarity,
  knowledgeLevel,
  isCurrent,
  hasActiveAssignment,
  delay,
  onClick,
}: CountryMarkerProps) {
  const [hovered, setHovered] = React.useState(false);
  const [visible, setVisible] = React.useState(false);

  // Staggered fade-in on mount (must be before early return)
  React.useEffect(() => {
    const timer = setTimeout(() => setVisible(true), delay);
    return () => clearTimeout(timer);
  }, [delay]);

  const country = getCountryMapDefinition(countryKey);
  const pos = getCountryMapPosition(countryKey);
  if (!country || !pos) return null;

  const { x, y } = pos;
  const tier = getTierColors(familiarity);
  const isCompact = isCompactCountryMapMarker(countryKey);

  // Dense regional clusters use smaller default markers to reduce crowding.
  const baseCore = isCompact ? 4 : 6;
  const baseRing = isCompact ? 8 : 14;
  const baseArc = isCompact ? 6.5 : 11;

  // Hover expands compact markers to the standard interaction target.
  const coreR = hovered && isCompact ? 6 : baseCore;
  const ringR = hovered && isCompact ? 14 : baseRing;
  const arcR = hovered && isCompact ? 11 : baseArc;

  const scale = hovered ? 1.3 : 1;

  return (
    <g
      role={onClick ? "button" : undefined}
      aria-label={onClick ? `${country.label}${isCurrent ? " (current location)" : ""}${hasActiveAssignment ? ", active assignment" : ""}, ${WORLD_TERMS.familiarity.shortLabel.toLowerCase()} ${familiarity}%, ${WORLD_TERMS.regionalKnowledge.shortLabel.toLowerCase()} ${knowledgeLevel}%` : undefined}
      tabIndex={onClick ? 0 : undefined}
      style={{
        cursor: onClick ? "pointer" : "default",
        opacity: visible ? 1 : 0,
        transition: "opacity 400ms ease",
      }}
      onClick={onClick}
      onKeyDown={(e) => {
        if (onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onClick();
        }
      }}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
      onMouseEnter={onClick ? () => setHovered(true) : undefined}
      onMouseLeave={onClick ? () => setHovered(false) : undefined}
    >
      {isCurrent && <CurrentLocationRing cx={x} cy={y} />}

      {/* Outer glow ring */}
      <circle
        cx={x}
        cy={y}
        r={ringR}
        fill="none"
        stroke={tier.glow}
        strokeWidth={1.5}
        opacity={hovered ? 0.7 : 0.3}
        style={{
          transition: "all 200ms ease",
          transform: `scale(${scale})`,
          transformOrigin: `${x}px ${y}px`,
        }}
      />

      {/* Familiarity arc */}
      <g style={{
        transform: `scale(${scale})`,
        transformOrigin: `${x}px ${y}px`,
        transition: "transform 200ms ease",
      }}>
        <FamiliarityArc cx={x} cy={y} r={arcR} familiarity={familiarity} color={tier.glow} />
      </g>

      {/* Core dot */}
      <circle
        cx={x}
        cy={y}
        r={coreR}
        fill={tier.core}
        stroke={isCurrent ? "#ddb777" : "#1c1917"}
        strokeWidth={isCurrent ? 2 : 1}
        filter={hovered ? "url(#marker-glow)" : undefined}
        style={{
          transition: "all 200ms ease",
          transform: `scale(${scale})`,
          transformOrigin: `${x}px ${y}px`,
        }}
      />

      {/* Labels appear on focus; the country browser provides a readable full list. */}
      {(hovered || isCurrent || hasActiveAssignment) && <text
        x={x}
        y={y + 1}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={isCompact && !hovered ? 3 : 4.5}
        fontWeight="700"
        fontFamily="system-ui, sans-serif"
        fill="#fff"
        pointerEvents="none"
        aria-hidden="true"
        style={{
          transition: "font-size 200ms ease",
          textShadow: "0 0 2px rgba(0,0,0,0.8)",
        }}
      >
        {country.abbreviation}
      </text>}

      {/* Full country name on hover — appears above marker */}
      {hovered && (
        <text
          x={x}
          y={y - ringR - 6}
          textAnchor="middle"
          dominantBaseline="auto"
          fontSize="9"
          fontWeight="600"
          fontFamily="system-ui, sans-serif"
          fill="#e4e4e7"
          pointerEvents="none"
          aria-hidden="true"
          style={{
            textShadow: "0 1px 4px rgba(0,0,0,0.9), 0 0 8px rgba(0,0,0,0.7)",
          }}
        >
          {country.label}
        </text>
      )}

      {/* Pulsing emerald dot for active assignments */}
      {hasActiveAssignment && (
        <circle
          cx={x + (isCompact && !hovered ? 4 : 6)}
          cy={y - (isCompact && !hovered ? 4 : 6)}
          r={3}
          fill="#b7d6a0"
          aria-hidden="true"
        >
        </circle>
      )}

      {/* Knowledge level indicator (F13) — small diamond badge bottom-right */}
      {hovered && knowledgeLevel > 0 && (
        <g aria-hidden="true">
          <rect
            x={x + (isCompact && !hovered ? 3 : 5) - 3.5}
            y={y + (isCompact && !hovered ? 3 : 5) - 3.5}
            width={7}
            height={7}
            rx={1.5}
            fill={
              knowledgeLevel >= 75 ? "#a855f7" :
              knowledgeLevel >= 50 ? "#6366f1" :
              knowledgeLevel >= 25 ? "#8b5cf6" :
              "#64748b"
            }
            stroke="#0a0a0a"
            strokeWidth={0.5}
            opacity={hovered ? 1 : 0.8}
          />
          <text
            x={x + (isCompact && !hovered ? 3 : 5)}
            y={y + (isCompact && !hovered ? 3 : 5) + 0.5}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={4}
            fontWeight="700"
            fontFamily="system-ui, sans-serif"
            fill="#fff"
            pointerEvents="none"
          >
            {knowledgeBandLabel(knowledgeLevel)}
          </text>
        </g>
      )}

      {/* Regional knowledge tooltip on hover */}
      {hovered && knowledgeLevel > 0 && (
        <text
          x={x}
          y={y + ringR + 10}
          textAnchor="middle"
          dominantBaseline="auto"
          fontSize="6"
          fontWeight="500"
          fontFamily="system-ui, sans-serif"
          fill="#c4b5fd"
          pointerEvents="none"
          aria-hidden="true"
          style={{
            textShadow: "0 1px 4px rgba(0,0,0,0.9)",
          }}
        >
          {WORLD_TERMS.regionalKnowledge.shortLabel}: {knowledgeLevel}%
        </text>
      )}
    </g>
  );
}

// =============================================================================
// MAIN COMPONENT
// =============================================================================

/**
 * WorldMap — immersive full-bleed world map with beacon-style country markers.
 *
 * Uses an illustrated background with canonical, image-calibrated beacon
 * markers. 5-tier color coding for familiarity, sonar pulse on current
 * location, and an animated flight path for active bookings all share the
 * same country-position resolver.
 */
export function WorldMap({
  countries,
  familiarityLevels = {},
  knowledgeLevels = {},
  currentLocation,
  activeAssignments = [],
  travelDestination,
  onCountryClick,
  svgRef,
}: WorldMapProps) {
  const activeSet = new Set(activeAssignments);
  const internalRef = React.useRef<SVGSVGElement>(null);
  const ref = svgRef ?? internalRef;

  return (
    <svg
      ref={ref}
      viewBox="0 0 800 450"
      preserveAspectRatio={onCountryClick ? "xMidYMid meet" : "xMidYMid slice"}
      aria-label={onCountryClick ? "World scouting map showing all scoutable countries" : undefined}
      aria-hidden={!onCountryClick || undefined}
      role={onCountryClick ? "group" : undefined}
      className="absolute inset-0 h-full w-full"
    >
      <GradientDefs />

      {/* Deep emerald ocean base */}
      <rect x="0" y="0" width="800" height="450" fill="#09130d" />

      {/* Luminous emerald-tinted world landmass layer */}
      <image
        href="/images/backgrounds/world-map.png"
        x="0"
        y="0"
        width="800"
        height="450"
        preserveAspectRatio="xMidYMid slice"
        style={{
          filter: "brightness(1.25) contrast(1.15) sepia(0.45) hue-rotate(84deg) saturate(1.55)",
          opacity: 0.78,
        }}
      />

      {/* Emerald radar bloom & subtle tactical latitude/longitude grid */}
      <rect x="0" y="0" width="800" height="450" fill="url(#world-emerald-bloom)" />
      <g fill="none" stroke="#b8dc9f" strokeOpacity="0.08" strokeWidth="0.8" aria-hidden="true">
        <circle cx="400" cy="210" r="95" strokeDasharray="3 5" />
        <circle cx="400" cy="210" r="185" strokeDasharray="4 6" />
        <circle cx="400" cy="210" r="285" strokeDasharray="5 7" />
        <line x1="0" y1="225" x2="800" y2="225" />
        <line x1="400" y1="0" x2="400" y2="450" />
      </g>

      {/* Flight path for active booking */}
      {travelDestination && currentLocation && (
        <FlightPath fromKey={currentLocation} toKey={travelDestination} />
      )}

      {/* Render all country markers */}
      {countries.map((key, idx) => {
        if (!getCountryMapDefinition(key)) return null;
        return (
          <CountryMarker
            key={key}
            countryKey={key}
            familiarity={familiarityLevels[key] ?? 0}
            knowledgeLevel={knowledgeLevels[key] ?? 0}
            isCurrent={key === currentLocation}
            hasActiveAssignment={activeSet.has(key)}
            delay={idx * 30}
            onClick={
              onCountryClick
                ? () => {
                    const pos = getCountryMapPosition(key);
                    if (pos) onCountryClick(key, pos.x, pos.y);
                  }
                : undefined
            }
          />
        );
      })}
    </svg>
  );
}

export {
  getCountryMapDefinition,
  getCountryMapPosition,
  getTierColors,
};
export type { TierColors };
