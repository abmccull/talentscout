import type { PitchAnimationType } from "@/engine/fieldwork/tacticalClips";

export interface Vec2 {
  x: number;
  y: number;
}

export interface KeyframedTrack {
  /** 4 control points at t = 0, 0.35, 0.70, 1.0 */
  points: readonly [Vec2, Vec2, Vec2, Vec2];
}

export interface PitchClipChoreography {
  focus: KeyframedTrack;
  teammates: readonly [KeyframedTrack, KeyframedTrack];
  opponents: readonly [KeyframedTrack, KeyframedTrack];
  ball: KeyframedTrack & {
    /** Optional vertical lift peak (px) during Beat 2 -> Beat 3 for crosses, headers, and shots. */
    loft?: number;
  };
  /** Highlighted passing channel / pressure zone polygon (subtle translucent fill). */
  zonePolygon?: string;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOut(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped < 0.5
    ? 2 * clamped * clamped
    : 1 - Math.pow(-2 * clamped + 2, 2) / 2;
}

/**
 * Evaluates a 4-keyframe track smoothly at normalized time t in [0, 1].
 * Beats: [0..0.35] Setup, [0.35..0.70] Action, [0.70..1.0] Outcome.
 */
export function sampleTrack(track: KeyframedTrack, t: number): Vec2 {
  const clamped = Math.max(0, Math.min(1, t));
  const [p0, p1, p2, p3] = track.points;
  if (clamped <= 0.35) {
    const u = easeInOut(clamped / 0.35);
    return { x: lerp(p0.x, p1.x, u), y: lerp(p0.y, p1.y, u) };
  }
  if (clamped <= 0.7) {
    const u = easeInOut((clamped - 0.35) / 0.35);
    return { x: lerp(p1.x, p2.x, u), y: lerp(p1.y, p2.y, u) };
  }
  const u = easeInOut((clamped - 0.7) / 0.3);
  return { x: lerp(p2.x, p3.x, u), y: lerp(p2.y, p3.y, u) };
}

export function sampleBall(
  ball: PitchClipChoreography["ball"],
  t: number,
): { x: number; y: number; groundY: number; elevation: number } {
  const ground = sampleTrack(ball, t);
  const loft = ball.loft ?? 0;
  let elevation = 0;
  if (loft > 0 && t > 0.35) {
    const arcT = Math.min(1, (t - 0.35) / 0.65);
    elevation = Math.sin(arcT * Math.PI) * loft;
  }
  return {
    x: ground.x,
    y: ground.y - elevation,
    groundY: ground.y,
    elevation,
  };
}

/**
 * Isometric pitch bounds: top=(204,16), right=(384,96), bottom=(186,258), left=(6,162).
 * Attacking direction for focus team is generally bottom-left -> top-right goal (310, 54).
 * Defending goal is bottom-left (75, 200).
 */
export function getPitchChoreography(
  type: PitchAnimationType,
  resolution: 0 | 1,
): PitchClipChoreography {
  switch (type) {
    case "throughBall":
      if (resolution === 0) {
        return {
          focus: { points: [{ x: 148, y: 158 }, { x: 164, y: 150 }, { x: 174, y: 142 }, { x: 184, y: 136 }] },
          teammates: [
            { points: [{ x: 222, y: 112 }, { x: 244, y: 98 }, { x: 274, y: 84 }, { x: 298, y: 74 }] },
            { points: [{ x: 108, y: 182 }, { x: 116, y: 174 }, { x: 130, y: 164 }, { x: 142, y: 156 }] },
          ],
          opponents: [
            { points: [{ x: 214, y: 134 }, { x: 208, y: 138 }, { x: 216, y: 128 }, { x: 230, y: 120 }] },
            { points: [{ x: 246, y: 116 }, { x: 252, y: 112 }, { x: 266, y: 102 }, { x: 276, y: 94 }] },
          ],
          ball: {
            points: [{ x: 116, y: 178 }, { x: 164, y: 150 }, { x: 226, y: 114 }, { x: 296, y: 76 }],
          },
          zonePolygon: "168,144 294,68 310,82 184,158",
        };
      }
      return {
        focus: { points: [{ x: 148, y: 158 }, { x: 164, y: 150 }, { x: 170, y: 146 }, { x: 172, y: 144 }] },
        teammates: [
          { points: [{ x: 224, y: 112 }, { x: 250, y: 96 }, { x: 278, y: 82 }, { x: 292, y: 76 }] },
          { points: [{ x: 108, y: 182 }, { x: 118, y: 174 }, { x: 126, y: 168 }, { x: 132, y: 164 }] },
        ],
        opponents: [
          { points: [{ x: 224, y: 136 }, { x: 218, y: 130 }, { x: 216, y: 118 }, { x: 196, y: 126 }] },
          { points: [{ x: 254, y: 112 }, { x: 256, y: 108 }, { x: 258, y: 104 }, { x: 252, y: 108 }] },
        ],
        ball: {
          points: [{ x: 116, y: 178 }, { x: 164, y: 150 }, { x: 216, y: 118 }, { x: 190, y: 130 }],
        },
        zonePolygon: "168,144 236,104 248,118 182,158",
      };

    case "cross":
      if (resolution === 0) {
        return {
          focus: { points: [{ x: 224, y: 194 }, { x: 264, y: 166 }, { x: 296, y: 142 }, { x: 306, y: 134 }] },
          teammates: [
            { points: [{ x: 196, y: 108 }, { x: 226, y: 88 }, { x: 262, y: 68 }, { x: 282, y: 60 }] },
            { points: [{ x: 172, y: 148 }, { x: 198, y: 128 }, { x: 220, y: 112 }, { x: 234, y: 104 }] },
          ],
          opponents: [
            { points: [{ x: 264, y: 172 }, { x: 276, y: 164 }, { x: 288, y: 158 }, { x: 292, y: 166 }] },
            { points: [{ x: 244, y: 84 }, { x: 256, y: 80 }, { x: 268, y: 84 }, { x: 276, y: 92 }] },
          ],
          ball: {
            points: [{ x: 228, y: 190 }, { x: 296, y: 142 }, { x: 286, y: 98 }, { x: 284, y: 62 }],
            loft: 34,
          },
          zonePolygon: "242,48 318,78 292,106 218,74",
        };
      }
      return {
        focus: { points: [{ x: 224, y: 194 }, { x: 258, y: 168 }, { x: 282, y: 150 }, { x: 286, y: 148 }] },
        teammates: [
          { points: [{ x: 198, y: 112 }, { x: 228, y: 92 }, { x: 258, y: 72 }, { x: 278, y: 62 }] },
          { points: [{ x: 168, y: 148 }, { x: 186, y: 132 }, { x: 202, y: 118 }, { x: 212, y: 114 }] },
        ],
        opponents: [
          { points: [{ x: 268, y: 174 }, { x: 282, y: 168 }, { x: 300, y: 164 }, { x: 316, y: 166 }] },
          { points: [{ x: 238, y: 92 }, { x: 246, y: 86 }, { x: 254, y: 88 }, { x: 256, y: 94 }] },
        ],
        ball: {
          points: [{ x: 228, y: 190 }, { x: 282, y: 150 }, { x: 246, y: 74 }, { x: 214, y: 26 }],
          loft: 42,
        },
        zonePolygon: "242,48 318,78 292,106 218,74",
      };

    case "dribble1v1":
      if (resolution === 0) {
        return {
          focus: { points: [{ x: 162, y: 186 }, { x: 198, y: 164 }, { x: 236, y: 152 }, { x: 278, y: 124 }] },
          teammates: [
            { points: [{ x: 196, y: 114 }, { x: 224, y: 96 }, { x: 254, y: 78 }, { x: 276, y: 68 }] },
            { points: [{ x: 122, y: 198 }, { x: 142, y: 186 }, { x: 164, y: 174 }, { x: 182, y: 164 }] },
          ],
          opponents: [
            { points: [{ x: 226, y: 152 }, { x: 218, y: 152 }, { x: 222, y: 164 }, { x: 244, y: 152 }] },
            { points: [{ x: 262, y: 102 }, { x: 268, y: 98 }, { x: 274, y: 96 }, { x: 284, y: 94 }] },
          ],
          ball: {
            points: [{ x: 168, y: 182 }, { x: 204, y: 160 }, { x: 242, y: 148 }, { x: 284, y: 120 }],
          },
          zonePolygon: "184,166 286,108 302,126 202,184",
        };
      }
      return {
        focus: { points: [{ x: 162, y: 186 }, { x: 196, y: 166 }, { x: 226, y: 152 }, { x: 238, y: 148 }] },
        teammates: [
          { points: [{ x: 196, y: 114 }, { x: 222, y: 98 }, { x: 242, y: 88 }, { x: 246, y: 86 }] },
          { points: [{ x: 122, y: 198 }, { x: 140, y: 186 }, { x: 156, y: 178 }, { x: 152, y: 184 }] },
        ],
        opponents: [
          { points: [{ x: 242, y: 140 }, { x: 228, y: 146 }, { x: 224, y: 148 }, { x: 204, y: 162 }] },
          { points: [{ x: 266, y: 104 }, { x: 264, y: 108 }, { x: 258, y: 116 }, { x: 256, y: 120 }] },
        ],
        ball: {
          points: [{ x: 168, y: 182 }, { x: 202, y: 162 }, { x: 228, y: 146 }, { x: 198, y: 164 }],
        },
        zonePolygon: "188,164 256,126 270,144 202,182",
      };

    case "finish":
      if (resolution === 0) {
        return {
          focus: { points: [{ x: 196, y: 116 }, { x: 226, y: 98 }, { x: 254, y: 80 }, { x: 266, y: 72 }] },
          teammates: [
            { points: [{ x: 156, y: 148 }, { x: 174, y: 136 }, { x: 190, y: 128 }, { x: 200, y: 124 }] },
            { points: [{ x: 246, y: 142 }, { x: 264, y: 130 }, { x: 280, y: 118 }, { x: 292, y: 112 }] },
          ],
          opponents: [
            { points: [{ x: 302, y: 56 }, { x: 300, y: 58 }, { x: 298, y: 60 }, { x: 306, y: 58 }] },
            { points: [{ x: 224, y: 118 }, { x: 234, y: 110 }, { x: 244, y: 104 }, { x: 250, y: 104 }] },
          ],
          ball: {
            points: [{ x: 164, y: 144 }, { x: 226, y: 98 }, { x: 260, y: 76 }, { x: 318, y: 52 }],
            loft: 12,
          },
          zonePolygon: "242,46 334,82 296,112 208,72",
        };
      }
      return {
        focus: { points: [{ x: 196, y: 116 }, { x: 226, y: 98 }, { x: 250, y: 82 }, { x: 256, y: 78 }] },
        teammates: [
          { points: [{ x: 156, y: 148 }, { x: 174, y: 136 }, { x: 188, y: 128 }, { x: 194, y: 126 }] },
          { points: [{ x: 246, y: 142 }, { x: 262, y: 130 }, { x: 276, y: 120 }, { x: 284, y: 118 }] },
        ],
        opponents: [
          { points: [{ x: 304, y: 56 }, { x: 298, y: 60 }, { x: 294, y: 64 }, { x: 292, y: 66 }] },
          { points: [{ x: 224, y: 118 }, { x: 234, y: 110 }, { x: 242, y: 106 }, { x: 246, y: 108 }] },
        ],
        ball: {
          points: [{ x: 164, y: 144 }, { x: 226, y: 98 }, { x: 284, y: 68 }, { x: 342, y: 42 }],
          loft: 22,
        },
        zonePolygon: "242,46 334,82 296,112 208,72",
      };

    case "defendDuel":
      if (resolution === 0) {
        return {
          focus: { points: [{ x: 154, y: 168 }, { x: 166, y: 156 }, { x: 182, y: 144 }, { x: 190, y: 136 }] },
          teammates: [
            { points: [{ x: 118, y: 186 }, { x: 126, y: 180 }, { x: 134, y: 172 }, { x: 146, y: 162 }] },
            { points: [{ x: 176, y: 204 }, { x: 186, y: 194 }, { x: 200, y: 184 }, { x: 214, y: 174 }] },
          ],
          opponents: [
            { points: [{ x: 238, y: 112 }, { x: 216, y: 126 }, { x: 206, y: 134 }, { x: 220, y: 146 }] },
            { points: [{ x: 196, y: 98 }, { x: 172, y: 114 }, { x: 156, y: 126 }, { x: 148, y: 132 }] },
          ],
          ball: {
            points: [{ x: 232, y: 116 }, { x: 204, y: 132 }, { x: 186, y: 144 }, { x: 214, y: 174 }],
          },
          zonePolygon: "140,148 214,108 232,126 160,170",
        };
      }
      return {
        focus: { points: [{ x: 154, y: 168 }, { x: 184, y: 150 }, { x: 204, y: 150 }, { x: 216, y: 158 }] },
        teammates: [
          { points: [{ x: 118, y: 186 }, { x: 114, y: 190 }, { x: 108, y: 196 }, { x: 96, y: 202 }] },
          { points: [{ x: 180, y: 204 }, { x: 172, y: 208 }, { x: 162, y: 210 }, { x: 152, y: 212 }] },
        ],
        opponents: [
          { points: [{ x: 238, y: 112 }, { x: 208, y: 128 }, { x: 194, y: 130 }, { x: 184, y: 128 }] },
          { points: [{ x: 188, y: 102 }, { x: 164, y: 122 }, { x: 138, y: 146 }, { x: 116, y: 166 }] },
        ],
        ball: {
          points: [{ x: 232, y: 116 }, { x: 204, y: 132 }, { x: 156, y: 142 }, { x: 118, y: 166 }],
        },
        zonePolygon: "100,158 178,116 196,136 120,180",
      };

    case "recoverySprint":
      if (resolution === 0) {
        return {
          focus: { points: [{ x: 222, y: 118 }, { x: 190, y: 142 }, { x: 154, y: 168 }, { x: 128, y: 184 }] },
          teammates: [
            { points: [{ x: 148, y: 196 }, { x: 138, y: 202 }, { x: 126, y: 206 }, { x: 118, y: 208 }] },
            { points: [{ x: 244, y: 160 }, { x: 220, y: 176 }, { x: 196, y: 190 }, { x: 176, y: 198 }] },
          ],
          opponents: [
            { points: [{ x: 202, y: 98 }, { x: 170, y: 126 }, { x: 144, y: 154 }, { x: 136, y: 170 }] },
            { points: [{ x: 256, y: 126 }, { x: 232, y: 142 }, { x: 208, y: 158 }, { x: 190, y: 168 }] },
          ],
          ball: {
            points: [{ x: 206, y: 102 }, { x: 168, y: 132 }, { x: 142, y: 162 }, { x: 120, y: 192 }],
          },
          zonePolygon: "110,164 206,96 226,112 132,184",
        };
      }
      return {
        focus: { points: [{ x: 234, y: 116 }, { x: 214, y: 134 }, { x: 192, y: 150 }, { x: 174, y: 164 }] },
        teammates: [
          { points: [{ x: 148, y: 196 }, { x: 136, y: 202 }, { x: 122, y: 208 }, { x: 108, y: 210 }] },
          { points: [{ x: 250, y: 160 }, { x: 234, y: 172 }, { x: 216, y: 184 }, { x: 202, y: 192 }] },
        ],
        opponents: [
          { points: [{ x: 202, y: 98 }, { x: 166, y: 128 }, { x: 130, y: 158 }, { x: 96, y: 182 }] },
          { points: [{ x: 256, y: 126 }, { x: 230, y: 144 }, { x: 200, y: 166 }, { x: 176, y: 182 }] },
        ],
        ball: {
          points: [{ x: 206, y: 102 }, { x: 164, y: 132 }, { x: 126, y: 160 }, { x: 92, y: 186 }],
        },
        zonePolygon: "88,166 206,94 226,112 110,188",
      };

    case "firstTouchTurn":
      if (resolution === 0) {
        return {
          focus: { points: [{ x: 184, y: 148 }, { x: 188, y: 144 }, { x: 204, y: 126 }, { x: 236, y: 108 }] },
          teammates: [
            { points: [{ x: 112, y: 184 }, { x: 120, y: 178 }, { x: 132, y: 170 }, { x: 144, y: 162 }] },
            { points: [{ x: 266, y: 92 }, { x: 276, y: 86 }, { x: 288, y: 80 }, { x: 300, y: 74 }] },
          ],
          opponents: [
            { points: [{ x: 218, y: 134 }, { x: 202, y: 142 }, { x: 192, y: 152 }, { x: 198, y: 154 }] },
            { points: [{ x: 248, y: 146 }, { x: 244, y: 142 }, { x: 248, y: 132 }, { x: 258, y: 122 }] },
          ],
          ball: {
            points: [{ x: 118, y: 180 }, { x: 188, y: 144 }, { x: 210, y: 122 }, { x: 242, y: 104 }],
            loft: 8,
          },
          zonePolygon: "170,136 242,96 258,116 186,158",
        };
      }
      return {
        focus: { points: [{ x: 184, y: 148 }, { x: 188, y: 144 }, { x: 192, y: 142 }, { x: 196, y: 146 }] },
        teammates: [
          { points: [{ x: 112, y: 184 }, { x: 120, y: 178 }, { x: 128, y: 174 }, { x: 124, y: 178 }] },
          { points: [{ x: 266, y: 92 }, { x: 272, y: 88 }, { x: 274, y: 88 }, { x: 266, y: 94 }] },
        ],
        opponents: [
          { points: [{ x: 222, y: 130 }, { x: 204, y: 138 }, { x: 212, y: 128 }, { x: 190, y: 132 }] },
          { points: [{ x: 248, y: 146 }, { x: 240, y: 140 }, { x: 232, y: 136 }, { x: 218, y: 142 }] },
        ],
        ball: {
          points: [{ x: 118, y: 180 }, { x: 188, y: 144 }, { x: 214, y: 128 }, { x: 184, y: 134 }],
          loft: 10,
        },
        zonePolygon: "170,136 226,112 240,132 186,158",
      };

    case "keeperAction":
      if (resolution === 0) {
        return {
          focus: { points: [{ x: 86, y: 196 }, { x: 96, y: 188 }, { x: 112, y: 176 }, { x: 114, y: 174 }] },
          teammates: [
            { points: [{ x: 124, y: 184 }, { x: 128, y: 182 }, { x: 136, y: 178 }, { x: 148, y: 168 }] },
            { points: [{ x: 142, y: 210 }, { x: 148, y: 206 }, { x: 158, y: 198 }, { x: 172, y: 188 }] },
          ],
          opponents: [
            { points: [{ x: 174, y: 128 }, { x: 152, y: 146 }, { x: 132, y: 164 }, { x: 128, y: 168 }] },
            { points: [{ x: 214, y: 162 }, { x: 192, y: 170 }, { x: 172, y: 178 }, { x: 166, y: 180 }] },
          ],
          ball: {
            points: [{ x: 204, y: 118 }, { x: 162, y: 146 }, { x: 114, y: 174 }, { x: 116, y: 172 }],
            loft: 26,
          },
          zonePolygon: "62,174 148,144 176,178 96,216",
        };
      }
      return {
        focus: { points: [{ x: 86, y: 196 }, { x: 88, y: 194 }, { x: 96, y: 188 }, { x: 100, y: 190 }] },
        teammates: [
          { points: [{ x: 124, y: 184 }, { x: 122, y: 186 }, { x: 118, y: 190 }, { x: 116, y: 192 }] },
          { points: [{ x: 144, y: 210 }, { x: 140, y: 212 }, { x: 136, y: 214 }, { x: 134, y: 214 }] },
        ],
        opponents: [
          { points: [{ x: 174, y: 128 }, { x: 148, y: 150 }, { x: 122, y: 172 }, { x: 114, y: 176 }] },
          { points: [{ x: 210, y: 160 }, { x: 184, y: 172 }, { x: 158, y: 184 }, { x: 144, y: 188 }] },
        ],
        ball: {
          points: [{ x: 204, y: 118 }, { x: 158, y: 148 }, { x: 122, y: 172 }, { x: 76, y: 202 }],
          loft: 22,
        },
        zonePolygon: "62,174 148,144 176,178 96,216",
      };
  }
}
