import type { EyeTestClipV2, GroundPoint, RunTrack } from "./touchlineFilmTypes";
import { rounded, trackPosition, within } from "./touchlineMotion";

type SupportRole = "passer" | "outlet" | "cover";
type LeadIn = readonly [GroundPoint, GroundPoint, GroundPoint, GroundPoint];
type FollowThrough = readonly [GroundPoint, GroundPoint, GroundPoint, GroundPoint, GroundPoint];

// Translate the entire run so a spare shirt starts in a free lane. Moving just
// the contact landmark would produce an artificial burst of speed at reception.
function clearReceivingLane(clip: EyeTestClipV2, receiverId: string, markerId: string, at: number) {
  const times = Array.from({ length: 43 }, (_, i) => Math.max(0, at - 0.5) + i / 30);
  const positions = new Map(clip.actors.map(actor =>
    [actor.id, times.map(t => trackPosition(clip.tracks[actor.id], t))] as const));
  const receiver = positions.get(receiverId)!;
  const marker = positions.get(markerId)!;
  const clearance = 1.15;
  const directions = [[0, 1], [0, -1], [1, 0], [-1, 0], [0.707, 0.707], [-0.707, 0.707], [0.707, -0.707], [-0.707, -0.707]];
  for (const actor of clip.actors) {
    const track = clip.tracks[actor.id];
    if (actor.role || actor.position === "GK" || track.length !== 5) continue;
    const path = positions.get(actor.id)!;
    const overlaps = (other: GroundPoint[], dx: number, dz: number) =>
      path.some(([x, z], i) => (x + dx - other[i][0]) ** 2 + (z + dz - other[i][1]) ** 2 < clearance ** 2);
    if (!overlaps(receiver, 0, 0) && !overlaps(marker, 0, 0)) continue;
    const neighbours = Array.from(positions).filter(([id]) => id !== actor.id);
    const xLimit = clip.ground.lengthM / 2 - 0.55;
    const zLimit = clip.ground.widthM / 2 - 0.55;
    let moved = false;
    for (let radius = 0.65; radius <= 12 && !moved; radius += 0.65) {
      for (const [lateralX, lateralZ] of directions) {
        const dx = rounded(lateralX * radius), dz = rounded(lateralZ * radius);
        if (track.some(([x, z]) => Math.abs(x + dx) > xLimit || Math.abs(z + dz) > zLimit)) continue;
        if (neighbours.some(([, other]) => overlaps(other, dx, dz))) continue;
        const offset = ([x, z]: GroundPoint): GroundPoint => [rounded(x + dx), rounded(z + dz)];
        clip.tracks[actor.id] = [offset(track[0]), offset(track[1]), offset(track[2]), offset(track[3]), offset(track[4])];
        positions.set(actor.id, path.map(offset));
        moved = true;
        break;
      }
    }
  }
}

/** Only the two nearest spare shirts have time to join the play after the first touch.
 * On a three-a-side court those shirts are already part of the main duel. */
export function recordPressureShapeReaction(clip: EyeTestClipV2) {
  const reception = clip.pressureReception;
  const arrival = clip.ballTravel[0];
  if (!reception || arrival?.toId !== reception.receiverId) return;
  const attackDirection = clip.attackingSide === "dark" ? 1 : -1;
  for (const side of ["dark", "light"] as const) {
    let nearest: { id: string; distance: number; widthSign: number } | undefined;
    for (const actor of clip.actors) {
      if (actor.side !== side || actor.position === "GK" || actor.role) continue;
      const [x, z] = trackPosition(clip.tracks[actor.id], arrival.end);
      const distance = Math.hypot(x - arrival.to[0], z - arrival.to[1]);
      if (distance < 6 || distance > 16 || (nearest && distance >= nearest.distance)) continue;
      nearest = { id: actor.id, distance, widthSign: z >= arrival.to[1] ? 1 : -1 };
    }
    if (!nearest) continue;
    const track = clip.tracks[nearest.id];
    if (track.length !== 5) continue;
    const attacking = side === clip.attackingSide;
    // A Hermite landmark can influence the preceding two intervals. Keeping both
    // neighbours of the reception intact preserves every frame before contact.
    const delayed = arrival.end > 2;
    const anchor = track[delayed ? 3 : 2];
    const depth = reception.outcome === "heavy" ? -3.6 : reception.outcome === "turn" ? 3.4 : attacking ? -1 : -0.45;
    const width = (reception.outcome === "heavy" ? !attacking : attacking) ? 1.8 : -1.3;
    const widthSign = nearest.widthSign;
    const position = (steps: number): GroundPoint => [
      rounded(within(anchor[0] + depth * attackDirection * steps, 0.8 - clip.ground.lengthM / 2, clip.ground.lengthM / 2 - 0.8)),
      rounded(within(anchor[1] + width * widthSign * steps, 0.8 - clip.ground.widthM / 2, clip.ground.widthM / 2 - 0.8)),
    ];
    clip.tracks[nearest.id] = [track[0], track[1], track[2], delayed ? track[3] : position(1), position(delayed ? 1 : 2)];
  }
  clearReceivingLane(clip, reception.receiverId, reception.markerId, arrival.end);
}

// The three shirts see the same pass. The first four landmarks keep them making
// the same approach through reception. Changes of stride show up after the touch.
const approach: Record<SupportRole, LeadIn> = {
  passer: [[-15, 6], [-12, 5], [-9, 4], [-6, 2.8]],
  outlet: [[-1, 7], [1, 7.2], [4, 7.4], [6.6, 7.4]],
  cover: [[10, 2], [8.9, 1.5], [7.9, 1.4], [8.2, 1]],
};

function run(role: SupportRole, finish: FollowThrough): RunTrack {
  return [...approach[role], ...finish];
}

function visibleRun(at: number, role: SupportRole, note: string) {
  return { at, role, pose: "run" as const, note, evidence: ["offBallMovement" as const] };
}

/** Local pitch metres, in attack direction. These tracks are recorded alongside the ball journeys. */
export function pressureReceptionSupport(branch: number) {
  if (branch === 0) {
    return {
      tracks: {
        passer: run("passer", [[-3.2, 2], [0.3, 2.8], [4.2, 4], [7.9, 4.4], [11.4, 3.5]]),
        outlet: run("outlet", [[11, 6.7], [14.2, 5.3], [16.9, 4], [19, 3.1], [21.1, 2.5]]),
        cover: run("cover", [[11.5, -0.6], [15.1, -2.2], [17.6, -2.6], [20, -1.6], [21.4, -0.5]]),
      },
      beats: [
        visibleRun(3.58, "outlet", "continues down the outside as the receiver moves beyond the first defender."),
        visibleRun(3.91, "cover", "drops diagonally inside the wide runner as the pass travels out."),
      ],
    };
  }
  if (branch === 1) {
    return {
      tracks: {
        passer: run("passer", [[-3.7, 1.3], [-0.3, 2.1], [4.1, 3.2], [7.8, 3], [11.4, 2.6]]),
        outlet: run("outlet", [[6.4, 8.5], [7.8, 9.5], [11.3, 9.2], [14.4, 7.6], [17.4, 6.2]]),
        cover: run("cover", [[6.3, -0.6], [8.1, -1.8], [11.1, 0.3], [14.3, 2.4], [17, 3.2]]),
      },
      beats: [
        visibleRun(3.56, "outlet", "checks the forward run and takes a step wider as the ball comes back."),
        visibleRun(4.08, "cover", "steps infield across the return lane while the ball is played back."),
      ],
    };
  }
  return {
    tracks: {
      passer: run("passer", [[-5.8, 1], [-7.5, -0.2], [-10.1, 0.1], [-12.6, 1.4], [-15.3, 1.9]]),
      outlet: run("outlet", [[4.1, 5.2], [0.9, 3.8], [-2, 2.2], [-5, 1.5], [-7, 2]]),
      cover: run("cover", [[7.6, 2.7], [5.5, 5], [1.9, 5.4], [-2.1, 5.1], [-6, 4.2]]),
    },
    beats: [
      visibleRun(3.62, "outlet", "turns back from the outside run as the other shirt collects the loose touch."),
      visibleRun(4.04, "cover", "peels outside the ball winner and runs up the other way."),
    ],
  };
}
