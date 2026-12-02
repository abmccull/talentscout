import type { EvidenceClassificationId, EyeTestMark, GameDate, GameState, ReflectionJournalEntry } from "../core/types";
import { hasWeeklyFixtureDuty } from "./staffAttendance";

export interface ColleagueFilmOpinion {
  markId: string;
  clipId: string;
  playerId: string;
  employeeId: string;
  employeeName: string;
  date: GameDate;
  reading: EvidenceClassificationId;
  nextWatch: string;
}

export const TOUCHLINE_CAMERA_PRICE = 180;

export function ownsRecordingKit(state: GameState) {
  const f = state.finances;
  return Boolean(f?.touchlineCamera || ["video_t3", "video_t4"].includes(f?.equipment?.loadout.video ?? ""));
}

export function buyTouchlineCamera(state: GameState): GameState {
  const f = state.finances;
  if (!f || f.careerPath !== "independent" || state.scout.careerPath === "club" || f.agencySolvency?.status === "bankrupt"
    || ownsRecordingKit(state) || f.balance < TOUCHLINE_CAMERA_PRICE) return state;
  const date = { season: state.currentSeason, week: state.currentWeek };
  return { ...state, finances: { ...f, balance: f.balance - TOUCHLINE_CAMERA_PRICE, touchlineCamera: date,
    transactions: [...f.transactions, { ...date, referenceId: "agency:touchline-camera", amount: -TOUCHLINE_CAMERA_PRICE,
      description: "Portable touchline camera", category: "asset" }] } };
}

export function recordedMarks(state: GameState) {
  const marks: { entry: ReflectionJournalEntry; mark: EyeTestMark }[] = [];
  for (const entry of Object.values(state.reflectionJournal ?? {})) {
    if (!entry.recordedForStaff) continue;
    for (const mark of entry.eyeTestMarks ?? []) {
      if (!mark.contextual && entry.eyeTestClips?.some(clip => clip.id === mark.clipId && clip.actors.some(a => a.id === mark.playerId))) marks.push({ entry, mark });
    }
  }
  return marks.sort((a, b) => b.entry.season - a.entry.season || b.entry.week - a.entry.week || a.mark.id.localeCompare(b.mark.id));
}

export function availableFilmColleagues(state: GameState) {
  const used = new Set(Object.values(state.reflectionJournal ?? {}).flatMap(e => (e.filmOpinions ?? [])
    .filter(o => o.date.season === state.currentSeason && o.date.week === state.currentWeek).map(o => o.employeeId)));
  return (state.finances?.employees ?? []).filter(e => ["mentee", "scout", "analyst"].includes(e.role) && !e.onLeave && !e.activeTraining
    && !e.currentAssignment?.fieldworkId && !e.currentAssignment?.placementCheckId && !used.has(e.id)
    && !hasWeeklyFixtureDuty(state.finances, e.id, { week: state.currentWeek, season: state.currentSeason }));
}

const NEXT_LOOK: Record<EvidenceClassificationId, string> = {
  technicalExecution: "Watch the same boot meet the ball at a different approach angle.",
  preReceiveDecision: "Watch the head and receiving side before the next pass arrives.",
  decisionMaking: "Look for a second outlet when the same passing lane closes.",
  pressureResponse: "Watch again with a defender arriving from the opposite shoulder.",
  offBallMovement: "Keep the player in view before the next teammate releases the ball.",
  physicalExecution: "Look for the support step and balance through the change of direction.",
  physicalRepeatability: "Follow the recovery run after a second intense effort.",
  anomaly: "Find a second appearance in comparable conditions.",
  noConclusion: "Take another view with the player, ball and closest defender visible together.",
};

export function askForFilmOpinion(state: GameState, markId: string, employeeId: string): GameState {
  const item = recordedMarks(state).find(row => row.mark.id === markId);
  const e = availableFilmColleagues(state).find(emp => emp.id === employeeId);
  if (!item || !e || item.entry.filmOpinions?.some(o => o.markId === markId)) return state;
  const { mark, entry } = item;
  const visible: EvidenceClassificationId[] = mark.supported.filter(read => read !== "noConclusion");
  const priority: EvidenceClassificationId[] = e.role === "analyst" ? ["decisionMaking", "offBallMovement", "preReceiveDecision"]
    : ["technicalExecution", "pressureResponse", "physicalExecution"];
  const ambiguous = visible.length > 1 && mark.confidence === "tentative";
  const reading = ambiguous && e.quality < 9 ? "noConclusion"
    : priority.find(read => visible.includes(read)) ?? visible[0] ?? "noConclusion";
  const opinion: ColleagueFilmOpinion = { markId, clipId: mark.clipId, employeeId, employeeName: e.name, playerId: mark.playerId,
    date: { week: state.currentWeek, season: state.currentSeason }, reading, nextWatch: NEXT_LOOK[reading] };
  return { ...state, reflectionJournal: { ...state.reflectionJournal, [entry.id]: { ...entry, filmOpinions: [...(entry.filmOpinions ?? []), opinion] } } };
}
