import { useId } from "react";
import type { GroundSnapshot, GroundSurface } from "@/engine/world/observationGroundTypes";

const materials: Record<GroundSurface, { field: string; apron: string; paint: string }> = {
  grass: { field: "#365b44", apron: "#2f4938", paint: "#c2d1ae" },
  artificial: { field: "#345f54", apron: "#304b43", paint: "#c2d8c6" },
  asphalt: { field: "#4c5355", apron: "#393f40", paint: "#e0d6bb" },
  concrete: { field: "#726e60", apron: "#57564d", paint: "#efe5c6" },
  clay: { field: "#8a5f48", apron: "#674d40", paint: "#f0ddbc" },
  wood: { field: "#9e7851", apron: "#765e46", paint: "#fcf0d7" },
  resin: { field: "#367476", apron: "#31585a", paint: "#f4ebc8" },
};

function drawEnd(ground: GroundSnapshot) {
  const { widthM, lengthM, goalWidthM, playersPerSide, indoor } = ground;
  const mid = widthM / 2,
    mouth = goalWidthM / 2;
  const dot = (x: number) => (
    <circle key={x} cx={x} cy={mid} r={Math.max(0.13, lengthM * 0.0025)} fill="currentColor" stroke="none" />
  );
  if (indoor) {
    // Two six-metre quarter circles meet the straight line across the goal mouth.
    const lowPost = mid - mouth,
      highPost = mid + mouth;
    return (
      <g data-pitch-area="futsal">
        <path
          vectorEffect="non-scaling-stroke"
          d={`M 0 ${lowPost - 6} A 6 6 0 0 1 6 ${lowPost} L 6 ${highPost} A 6 6 0 0 1 0 ${highPost + 6}`}
        />
        {dot(6)}
        {dot(10)}
      </g>
    );
  }
  if (playersPerSide < 7) {
    const radius = Math.min(widthM * 0.32, mouth + 2, 4, lengthM * 0.13);
    return (
      <path
        data-pitch-area="small-sided"
        vectorEffect="non-scaling-stroke"
        d={`M 0 ${mid - radius} A ${radius} ${radius} 0 0 1 0 ${mid + radius}`}
      />
    );
  }
  const depth = Math.min(16.5, lengthM * 0.175),
    halfWidth = Math.min(20.16, widthM * 0.315);
  const goalArea = depth / 3,
    penaltySpot = (depth * 2) / 3;
  const arc = Math.min(9.15, depth * 0.6),
    y = Math.sqrt(arc ** 2 - (depth - penaltySpot) ** 2);
  return (
    <g data-pitch-area="football">
      <path vectorEffect="non-scaling-stroke" d={`M 0 ${mid - halfWidth} H ${depth} V ${mid + halfWidth} H 0`} />
      <path
        vectorEffect="non-scaling-stroke"
        d={`M 0 ${mid - mouth - goalArea} H ${goalArea} V ${mid + mouth + goalArea} H 0`}
      />
      <path
        vectorEffect="non-scaling-stroke"
        d={`M ${depth} ${mid - y} A ${arc} ${arc} 0 0 1 ${depth} ${mid + y}`}
      />
      {dot(penaltySpot)}
    </g>
  );
}

/** Paint the archived playing area beneath the actors. Both views reserve four percent for runoff and goals. */
export function TacticalPitchSurface({ ground, goalEnd = false }: { ground: GroundSnapshot; goalEnd?: boolean }) {
  const { lengthM, widthM, surface, indoor } = ground;
  const { field, apron, paint } = materials[surface];
  const grain = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const wood = surface === "wood",
    turf = surface === "grass" || surface === "artificial";
  const patternWidth = wood ? 2.4 : 10,
    patternHeight = wood ? 0.55 : 10;
  const circle = indoor ? 3 : Math.min(9.15, widthM * 0.15);
  const mouth = ground.goalWidthM / 2;
  const depth = Math.min(1.6, lengthM * 0.034);
  const viewBox = goalEnd ? `0 0 ${widthM} ${lengthM}` : `0 0 ${lengthM} ${widthM}`;
  const rotation = goalEnd ? `matrix(0 -1 1 0 0 ${lengthM})` : undefined;
  const endMarkings = drawEnd(ground);
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-testid="tactical-pitch-surface"
      data-layout={ground.layout}
      data-surface={surface}
      className="pointer-events-none absolute inset-0 h-full w-full"
      width="100%"
      height="100%"
    >
      <rect width="100%" height="100%" fill={apron} />
      <svg x="4%" y="4%" width="92%" height="92%" viewBox={viewBox} preserveAspectRatio="none" overflow="visible">
        <g transform={rotation}>
          <defs>
            <pattern id={grain} patternUnits="userSpaceOnUse" width={patternWidth} height={patternHeight}>
              {wood ? (
                <path d="M 0 0 H 2.4 M .8 0 V .55" fill="none" stroke="#453525" opacity=".27" strokeWidth=".035" />
              ) : (
                <rect width="5" height="10" fill="#c8d6a8" opacity=".055" />
              )}
            </pattern>
          </defs>
          <rect width={lengthM} height={widthM} fill={field} />
          {(wood || turf) && <rect width={lengthM} height={widthM} fill={`url(#${grain})`} />}
          <g fill="none" color={paint} stroke="currentColor" strokeWidth="1.15" opacity=".89">
            <rect width={lengthM} height={widthM} vectorEffect="non-scaling-stroke" />
            <path d={`M ${lengthM / 2} 0 V ${widthM}`} vectorEffect="non-scaling-stroke" />
            <circle cx={lengthM / 2} cy={widthM / 2} r={circle} vectorEffect="non-scaling-stroke" />
            <circle
              cx={lengthM / 2}
              cy={widthM / 2}
              r={Math.max(0.12, lengthM * 0.002)}
              fill="currentColor"
              stroke="none"
            />
            {[false, true].map((away) => (
              <g key={String(away)} transform={away ? `translate(${lengthM} 0) scale(-1 1)` : undefined}>
                <path
                  vectorEffect="non-scaling-stroke"
                  d={`M 0 ${widthM / 2 - mouth} H ${-depth} V ${widthM / 2 + mouth} H 0`}
                />
                {endMarkings}
              </g>
            ))}
          </g>
        </g>
      </svg>
    </svg>
  );
}
