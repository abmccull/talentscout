import type { EvidenceClassificationId } from "../core/types";
import type { GroundSnapshot } from "../world/observationGroundTypes";
import type { EyeTestActor } from "./legacyEyeTestFilm";

export type KeeperOutcome = "catch" | "parry" | "miss" | "drop";
export type BallVector = [number, number, number];
export type BallEvent =
  | "kick"
  | "flight"
  | "touch"
  | "throw"
  | "header"
  | "parry"
  | "ground"
  | "post"
  | "crossbar"
  | "board"
  | "wall"
  | "net"
  | "goalLine"
  | "touchline"
  | "rest"
  | "hold";

/** World metres, seconds and radians. Each interval starts at a recorded release, touch or boundary.
 * p + vt + at²/2 is valid everywhere inside the interval, including after a backward seek. */
export interface BallSegmentV3 {
  start: number;
  end: number;
  event: BallEvent;
  p: BallVector;
  v: BallVector;
  a: BallVector;
  omega: BallVector;
  angularAcceleration?: BallVector;
  ownerId?: string;
}
export type GroundPoint = readonly [number, number];
type FourSteps = readonly [GroundPoint, GroundPoint, GroundPoint, GroundPoint];
/** A complete eight-second run. Original recordings have two-second landmarks; quick changes of pace use one-second landmarks. */
export type RunTrack = readonly [GroundPoint, ...FourSteps, ...GroundPoint[]];
export type FilmRole = "passer" | "runner" | "outlet" | "marker" | "cover" | "keeper";
export type BodyPose =
  | "idle"
  | "run"
  | "open"
  | "scan"
  | "receive"
  | "kick"
  | "jockey"
  | "header"
  | "dive"
  | "catch"
  | "throw";
export type ActionFamily =
  | "receiveUnderPressure"
  | "decoyRun"
  | "delayTwoOnOne"
  | "supportAngle"
  | "pressEscape"
  | "recoveryRun"
  | "farPostCover"
  | "looseBallRecovery"
  | "cutbackFinish"
  | "aerialDuel"
  | "keeperLowCross"
  | "keeperDistribution";

export interface GlancingHeader {
  /** Outward bearing of the firm brow in pitch metres, independent of the ball's exit. */
  bearing: number;
  side: "left" | "right";
}

export interface FilmEvent {
  header?: GlancingHeader;
  /** Another shirt that the recorded glance physically turns towards. */
  lookAtId?: string;
  at: number;
  actorId: string;
  kind: BodyPose;
  description: string;
  classifications: readonly EvidenceClassificationId[];
  /** The football action's visible duration, centered on contact, in seconds. */
  span: number;
  turn?: number;
  /** Recorded body bearing at the action, measured from the pitch length axis. */
  facing?: number;
  /** A physical distinction the pose alone cannot express (a placed pass versus a shot, or a dive that misses). */
  capture?: "shoot" | "save" | "saveAttempt" | "pickup";
  reachSide?: "left" | "right";
  /** The keeper performance recorded when a new contact timeline is compiled. */
  handling?: KeeperOutcome;
}

/** The ball rolls freely between these recorded touches during one player's ground possession. */
export interface GroundCarry {
  actorId: string;
  touches: { at: number; point: GroundPoint }[];
  /** Interior touches have room for a complete boot contact before any adjacent pass or reception. */
  timedContacts?: true;
}

export interface CapturedMotion {
  kind: "pass" | "shoot" | "receive" | "dribble" | "defend" | "save";
  phase: number;
  weight: number;
  /** World time of the corresponding boot or glove contact. An attempted save has no contact. */
  contactAt?: number;
}

export interface BallJourney {
  /** Intended delivery, measured before the receiver or an opponent adjusts to the actual ball. */
  aimPoint?: GroundPoint;
  intendedToId?: string;
  /** Original rolling delivery, truncated by a physically reachable boot on the way. */
  unopposed?: { to: GroundPoint; end:number };
  /** Recorded interval from this controlled first touch to the next available touch in stride. */
  settleTime?: number;
  start: number;
  end: number;
  fromId: string;
  toId?: string;
  from: GroundPoint;
  to: GroundPoint;
  startHeight: number;
  endHeight: number;
  /** Apex above the linear interpolation of the two contact heights. */
  lift: number;
  /** Weight of rolling deceleration along the ground. */
  drag: number;
  landing: "boot" | "hands" | "head" | "free";
}

/** A bounded physical recording in pitch metres. It contains everything needed to replay the action. */
export interface EyeTestClipV2 {
  v: 2;
  /** The optional second edition of V3 physical performance. V2 writers leave this absent. */
  performanceRevision?: 2;
  /** Selects the third-edition motion and appearance when replaying a newly recorded V3 film. */
  observationRevision?: 3;
  /** Selects the recorded header, shoulder check and touchline presentation for new watches. */
  watchRevision?: 1;
  /** New recordings place their witnesses at the facilities of the saved pitch. */
  sidelineRevision?: 1;
  id: string;
  sourceId: string;
  /** Football between recorded scoring incidents, reconstructed against the fixture's eligible appearances. */
  officialFixture?: {
    id: string;
    homeClubId: string;
    awayClubId: string;
    minute: number;
    basis: "matchSheet" | "kickoffSheet";
    goalContext?: { minute: number; scorerId: string; assistId?: string };
  };
  minute: number;
  family: ActionFamily;
  pattern: ActionFamily;
  duration: 8;
  attackingSide: "dark" | "light";
  mirrored: boolean;
  venue: "smallSided" | "fullPitch";
  viewpoint?: "touchline" | "goalEnd";
  response?: never;
  ground: GroundSnapshot;
  actors: EyeTestActor[];
  tracks: Record<string, RunTrack>;
  firstOwner: string;
  initialBallHeight: number;
  contactFeet?: Record<string, "left" | "right">;
  /** Physical direction for the paired receiving performance, absent from earlier v2 recordings. */
  pressureReception?: {
    outcome: "turn" | "protect" | "heavy";
    receiverId: string;
    markerId: string;
    at: number;
  };
  ballTravel: BallJourney[];
  events: FilmEvent[];
  /** Absent on older films, which replay with their original possession and pose sampler. */
  groundCarries?: GroundCarry[];
  restart?: {
    kind: "kickIn" | "throwIn";
    takerId: string;
    outAt: number;
    /** For newer recordings the rested ball, placement and lifted throw all have trajectory intervals. */
    rollEndsAt?: number;
    readyAt: number;
    takenAt: number;
    spot: GroundPoint;
  };
}

/** Seconds from the start of the passage. All times are written to millisecond precision. */
export interface RecordedContact {
  header?: GlancingHeader;
  actorId: string;
  motion: "pass" | "shoot" | "receive" | "dribble" | "save" | "throw" | "header" | "collect";
  take: "push" | "disguised" | "driven" | "cutback" | "shot" | "cushion" | "acrossBody" | "protect" | "heavy" | "carry" | "catch" | "parry" | "miss" | "drop" | "throw" | "header" | "pickup";
  foot: "left" | "right";
  supportFoot: "left" | "right";
  plantAt: number;
  backswingAt: number;
  at: number;
  followThroughAt: number;
  recoveryAt: number;
  /** Outgoing bearing for a release, body bearing at a reception. */
  heading: number;
  approachSpeed: number;
  surface: "instep" | "inside" | "toe" | "glove" | "head" | "hand";
  outcome: "release" | "control" | "loose" | "catch" | "parry" | "miss";
}

export interface EyeTestClipV3 extends Omit<EyeTestClipV2, "v"> {
  v: 3;
  /** Pre-release v3 archives without this flag store asset socket names. New films use the player's own left and right. */
  sideConvention?: "anatomical";
  looseBallRuns?: import("./looseBallRuns").LooseBallRun[];
  contacts: RecordedContact[];
  ballSegments: BallSegmentV3[];
}

export type PhysicalEyeTestClip = EyeTestClipV2 | EyeTestClipV3;

export interface TouchlineActorPose {
  /** The recorded action on this step, including its off-ball preparation and recovery. */
  contact?: RecordedContact;
  x: number;
  z: number;
  heading: number;
  /** Bearing of the run, independent of the player's hips while shielding or backpedalling. */
  travelHeading?: number;
  headTurn: number;
  speed: number;
  pose: BodyPose;
  phase: number;
  gaitPhase?: number;
  /** Envelope of an authored event including where adjacent gestures hand over mid-clip. */
  actionWeight?: number;
  motion?: CapturedMotion;
  foot: "left" | "right";
}
export interface TouchlineSample {
  actors: Record<string, TouchlineActorPose>;
  ball: { x: number; y: number; z: number };
  ownerId?: string;
  /** Absolute rotation in radians, repeatable after a seek. */
  ballSpin?: { x: number; y: number; z: number };
}
