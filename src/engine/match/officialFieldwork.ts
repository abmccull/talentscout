import type { MatchPhase, Player } from "../core/types";
import { describeFieldworkIncident } from "../fieldwork/incidents";
import { chooseFieldworkCandidate } from "../fieldwork/history";
import { openingFieldArea, type FieldArea } from "../fieldwork/areas";
import { describeRolePassage } from "./rolePassages";
import type { FixtureSpell, FixtureVantage, FixtureWitness } from "./officialFieldworkTypes";

export function officialLineup(home: readonly string[], away: readonly string[], phases: readonly MatchPhase[], through: number) {
  const sides = {home: new Set(home), away: new Set(away)};
  for (let i = 0; i <= through && i < phases.length; i++) {
    for (const e of phases[i].events) {
      const side = sides.home.has(e.playerId) ? sides.home : sides.away;
      if (e.substituteId) { side.delete(e.playerId); side.add(e.substituteId); }
      if (e.card?.type === "red") side.delete(e.playerId);
    }
  }
  return sides;
}

/** Only actual timed incidents and official score-sheet events can substantiate a dated account.
 * Ordinary shot/cross counts are placed into illustrative phases in older code. They carry no eyewitness precision. */
export function witnessOfficialSpell(fixtureId: string, index: number, phase: MatchPhase, subjectId: string | null,
  players: Record<string, Player>, recentProblems: ReadonlySet<string> = new Set(), area?: FieldArea,
  witnessedHere: readonly string[] = []): FixtureSpell {
  const accounts: FixtureWitness[] = [];
  const name = (id: string) => {
    const player = players[id];
    return player && [player.firstName, player.lastName].filter(Boolean).join(" ");
  };
  for (const [eventIndex, event] of phase.events.entries()) {
    const role = event.rolePassage;
    const incident = role?.fieldwork;
    if (!role && event.type !== "goal" && !event.substituteId && !event.card) continue;
    if (role && area && openingFieldArea(incident?.problemId) !== area) continue;
    const people: FixtureWitness["people"] = [];
    const add = (id: string | undefined, job: FixtureWitness["people"][number]["job"]) => {
      if (id && !people.some(p => p.id === id)) {
        const n = name(id);
        if (n) people.push({id, name:n, job});
      }
    };
    add(event.playerId, "Actor");
    add(incident?.partnerId ?? event.assistId ?? event.substituteId, "Teammate");
    add(incident?.opponentId, "Opponent");
    if (!people.length || people[0].id !== event.playerId) continue;
    const vantage: FixtureVantage = !role || !subjectId ? "wide" : event.playerId === subjectId ? "actor"
      : incident?.partnerId === subjectId ? "partner" : incident?.opponentId === subjectId ? "opponent" : "wide";
    // A personal watch exposes that person's work plus public score-sheet facts.
    if (role && subjectId && vantage === "wide") continue;
    const subject = (vantage === "partner" || vantage === "opponent") ? people.find(p => p.id === subjectId) : people[0];
    if (!subject) continue;
    let detail: string;
    if (incident) detail = describeFieldworkIncident(incident, vantage);
    else if (role && vantage === "actor") detail = subject.name + " " + describeRolePassage(role) + ".";
    else if (role) detail = subject.name + " was involved in play. From across the pitch the decision was unclear.";
    else detail = event.description.replace(/^\d+'\s*—\s*/, "");
    accounts.push({ id: fixtureId + "/" + index + "/" + eventIndex, minute: event.minute,
      playerId: subject.id, playerName: subject.name, detail, vantage, people, eventIndex,
      ...(!role && {publicSheet:true as const}), ...(incident && {problemId:incident.problemId}) });
  }
  // On a wide watch show one or two distinct football problems in an otherwise busy spell.
  // Goals, substitutions and cards remain in the account and no attendance choice resimulates them.
  const roles = accounts.filter(a => !!phase.events[a.eventIndex].rolePassage);
  let selected = roles;
  if (!subjectId && roles.length > 2) {
    const choices = [...roles];
    const current = [...witnessedHere];
    const previous = [...recentProblems];
    selected = [];
    while (selected.length < 2) {
      const index = chooseFieldworkCandidate(choices.map(a => a.problemId ?? ""), previous, current);
      const [account] = choices.splice(index, 1);
      selected.push(account);
      if (account.problemId) current.push(account.problemId);
    }
  }
  const shown = new Set(selected.map(a => a.id));
  return {index, start:phase.minute, end:phase.endMinute ?? phase.minute, subjectId, ...(area && {area}),
    accounts:accounts.filter(a => !phase.events[a.eventIndex].rolePassage || shown.has(a.id)) };
}
