import type { AttributeComparisonEntry, Position, ScoutReport } from "@/engine/core/types";
import { calculatePositionFit } from "@/engine/reports/comparison";

export const PLAYER_COLORS = [
  { text: "text-[var(--primary)]", bg: "bg-emerald-500", border: "border-emerald-500", fill: "#b7d6a0" },
  { text: "text-[var(--signal-focus)]", bg: "bg-sky-500", border: "border-sky-500", fill: "#9bbccc" },
  { text: "text-[var(--signal-moment)]", bg: "bg-amber-500", border: "border-amber-500", fill: "#ddb777" },
];

const RADAR_SIZE = 280;
const RADAR_CENTER = RADAR_SIZE / 2;
const RADAR_RADIUS = 110;
const RADAR_LEVELS = 4; // concentric rings

interface RadarChartProps {
  attributes: Pick<AttributeComparisonEntry, "attribute" | "values">[];
  playerCount: number;
}

export function RadarChart({ attributes, playerCount }: RadarChartProps) {
  // Chart only axes with a reading for every player. Unknown values have no radius.
  const radarAttrs = attributes.filter((row) => row.values.slice(0, playerCount).length === playerCount
    && row.values.slice(0, playerCount).every((value) => value > 0)).slice(0, 12);
  if (radarAttrs.length < 3) return null;
  const count = radarAttrs.length;
  const angleStep = (2 * Math.PI) / count;

  function polarToXY(angle: number, radius: number): [number, number] {
    return [
      RADAR_CENTER + radius * Math.sin(angle),
      RADAR_CENTER - radius * Math.cos(angle),
    ];
  }

  // Concentric level rings
  const rings = [];
  for (let level = 1; level <= RADAR_LEVELS; level++) {
    const r = (RADAR_RADIUS / RADAR_LEVELS) * level;
    const pts = [];
    for (let i = 0; i < count; i++) {
      pts.push(polarToXY(i * angleStep, r));
    }
    rings.push(
      <polygon
        key={`ring-${level}`}
        points={pts.map(([x, y]) => `${x},${y}`).join(" ")}
        fill="none"
        stroke="#27272a"
        strokeWidth={1}
      />,
    );
  }

  // Spoke lines
  const spokes = radarAttrs.map((_, i) => {
    const [x, y] = polarToXY(i * angleStep, RADAR_RADIUS);
    return (
      <line
        key={`spoke-${i}`}
        x1={RADAR_CENTER}
        y1={RADAR_CENTER}
        x2={x}
        y2={y}
        stroke="#27272a"
        strokeWidth={1}
      />
    );
  });

  // Labels
  const labels = radarAttrs.map((attr, i) => {
    const [x, y] = polarToXY(i * angleStep, RADAR_RADIUS + 22);
    const name = String(attr.attribute).replace(/([A-Z])/g, " $1").trim();
    const shortName = name.length > 10 ? name.slice(0, 8) + ".." : name;
    return (
      <text
        key={`label-${i}`}
        x={x}
        y={y}
        textAnchor="middle"
        dominantBaseline="middle"
        className="fill-[var(--muted-foreground)] text-xs"
      >
        {shortName}
      </text>
    );
  });

  // Player polygons
  const playerPolygons = [];
  for (let p = 0; p < playerCount; p++) {
    const points = radarAttrs.map((attr, i) => {
      const value = attr.values[p] ?? 0;
      const r = (value / 20) * RADAR_RADIUS;
      return polarToXY(i * angleStep, r);
    });

    playerPolygons.push(
      <polygon
        key={`player-${p}`}
        points={points.map(([x, y]) => `${x},${y}`).join(" ")}
        fill={PLAYER_COLORS[p].fill}
        fillOpacity={0.15}
        stroke={PLAYER_COLORS[p].fill}
        strokeWidth={2}
        strokeOpacity={0.8}
      />,
    );
  }

  return (
    <svg
      viewBox={`0 0 ${RADAR_SIZE} ${RADAR_SIZE}`}
      className="w-full max-w-[320px] mx-auto"
      role="img"
      aria-label="Radar chart comparing observed player attributes"
    >
      {rings}
      {spokes}
      {playerPolygons}
      {labels}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Position Suitability Bars
// ---------------------------------------------------------------------------

const ALL_POSITIONS: Position[] = ["GK", "CB", "LB", "RB", "CDM", "CM", "CAM", "LW", "RW", "ST"];

interface PositionBarsProps {
  reports: ScoutReport[];
  playerNames: string[];
}

export function PositionBars({ reports, playerNames }: PositionBarsProps) {
  const positions = ALL_POSITIONS.filter((pos) => pos !== "GK"); // GK rarely compared with outfield

  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-quiet mb-3">
        Position Suitability
      </h3>
      {positions.map((pos) => (
        <div key={pos} className="flex items-center gap-2">
          <span className="w-10 shrink-0 text-xs font-mono text-zinc-400">{pos}</span>
          <div className="flex-1 flex gap-1">
            {reports.map((report, idx) => {
              const fit = calculatePositionFit(report, pos);
              return (
                <div
                  key={report.id}
                  className="flex-1 relative h-5 rounded-full bg-[#1a1a1a] overflow-hidden"
                  title={`${playerNames[idx]}: ${fit}% fit for ${pos}`}
                >
                  <div
                    className={`absolute left-0 top-0 h-full rounded-full ${PLAYER_COLORS[idx].bg} opacity-70`}
                    style={{ width: `${fit}%` }}
                  />
                  <span className="absolute inset-0 flex items-center justify-center text-meta font-mono text-white/80">
                    {fit}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Strengths / Weaknesses Comparison Matrix
// ---------------------------------------------------------------------------

interface StrengthWeaknessMatrixProps {
  reports: Pick<ScoutReport, "id" | "strengths" | "weaknesses">[];
  playerNames: string[];
}

export function StrengthWeaknessMatrix({ reports, playerNames }: StrengthWeaknessMatrixProps) {
  // Collect all unique strengths and weaknesses
  const allStrengths = [...new Set(reports.flatMap((r) => r.strengths))];
  const allWeaknesses = [...new Set(reports.flatMap((r) => r.weaknesses))];

  return (
    <div className="space-y-4">
      {allStrengths.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-quiet mb-2">
            Strengths Comparison
          </h3>
          <div className="space-y-1">
            {allStrengths.map((s, i) => (
              <div key={i} className="flex items-start gap-2 text-xs">
                <span className="text-emerald-600 shrink-0 mt-0.5">+</span>
                <span className="flex-1 text-zinc-400">{s.length > 60 ? s.slice(0, 57) + "..." : s}</span>
                <div className="flex gap-1 shrink-0">
                  {reports.map((r, idx) => (
                    <span
                      key={r.id}
                      className={`w-5 h-5 rounded-full text-xs flex items-center justify-center font-bold ${
                        r.strengths.includes(s)
                          ? `${PLAYER_COLORS[idx].bg} text-black`
                          : "bg-[#1a1a1a] text-quiet"
                      }`}
                      title={playerNames[idx]}
                    >
                      {idx + 1}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {allWeaknesses.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-quiet mb-2">
            Weaknesses Comparison
          </h3>
          <div className="space-y-1">
            {allWeaknesses.map((w, i) => (
              <div key={i} className="flex items-start gap-2 text-xs">
                <span className="text-red-600 shrink-0 mt-0.5">-</span>
                <span className="flex-1 text-zinc-400">{w.length > 60 ? w.slice(0, 57) + "..." : w}</span>
                <div className="flex gap-1 shrink-0">
                  {reports.map((r, idx) => (
                    <span
                      key={r.id}
                      className={`w-5 h-5 rounded-full text-xs flex items-center justify-center font-bold ${
                        r.weaknesses.includes(w)
                          ? "bg-red-500 text-black"
                          : "bg-[#1a1a1a] text-quiet"
                      }`}
                      title={playerNames[idx]}
                    >
                      {idx + 1}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
