import type { GameDate, GameState, InboxMessage, PlayerMovementEvent } from "../core/types";
import type { VerifiedScoutFind } from "../core/types/discovery";
import type { TickResult } from "../core/weekly/types";
import { gameDateOrdinal } from "../core/gameDate";
import { getFixtureSeason } from "../world/fixtures";
import { normalizeCountryKey } from "@/lib/country";
import { officialSheets, hostRating } from "../finance/agencyPlacementMilestones";
import { signingReport, SUSTAINED_SENIOR_MINUTES } from "./placementLearning";
import { readDecisionEvidenceObservationIds } from "../reports/archivedDecisionEvidence";

type Registration = {
  playerId: string;
  clubId: string;
  sourceId: string;
  registered: GameDate;
  movementId?: string;
  referral?: { kind: "observation" | "report"; sent: GameDate };
  youth?: boolean;
};
type FindSource = Pick<
  VerifiedScoutFind,
  "playerId" | "clubId" | "registrationId" | "sourceId" | "employeeId" | "employeeName" | "country" | "observationId"
>;

function registrations(s: GameState): Registration[] {
  const rows: Registration[] = [];
  for (const intro of Object.values(s.seniorIntroductions ?? {})) {
    if (intro.status === "registered" && intro.scoutId === s.scout.id && intro.resolved && intro.movementId) {
      rows.push({
        playerId: intro.playerId,
        clubId: intro.clubId,
        sourceId: intro.source.id,
        registered: intro.resolved,
        movementId: intro.movementId,
        ...(intro.source.kind !== "freeAgentDiscovery" && { referral: { kind: intro.source.kind, sent: intro.sent } }),
      });
    }
  }
  for (const alum of s.alumniRecords ?? []) {
    const report = signingReport(s.scout, s, alum);
    if (report)
      rows.push({
        playerId: alum.playerId,
        clubId: alum.placedClubId,
        sourceId: report.id,
        registered: { season: alum.placedSeason, week: alum.placedWeek },
        youth: true,
      });
  }
  for (const transfer of s.transferRecords ?? []) {
    if (
      transfer.scoutId === s.scout.id &&
      transfer.recruitmentOpportunityId &&
      transfer.deliveredReportId === transfer.reportId &&
      transfer.registrationMovementId
    ) {
      rows.push({
        playerId: transfer.playerId,
        clubId: transfer.toClubId,
        sourceId: transfer.reportId,
        registered: { season: transfer.transferSeason, week: transfer.transferWeek },
        movementId: transfer.registrationMovementId,
      });
    }
  }
  return rows;
}

function originalLiveObservation(s: GameState, registration: Registration) {
  const referral = registration.referral;
  if (!referral?.sent) return;
  const sent = gameDateOrdinal(referral.sent);
  let evidenceCutoff = sent;
  let ids = [registration.sourceId];
  if (referral.kind === "report") {
    const report = s.reports?.[registration.sourceId];
    if (
      report?.id !== registration.sourceId ||
      report.playerId !== registration.playerId ||
      report.scoutId !== s.scout.id ||
      gameDateOrdinal({ season: report.submittedSeason, week: report.submittedWeek }) > sent
    )
      return;
    evidenceCutoff = gameDateOrdinal({ season: report.submittedSeason, week: report.submittedWeek });
    ids = [
      ...new Set([...(report.evidenceObservationIds ?? []), ...(readDecisionEvidenceObservationIds(report) ?? [])]),
    ];
  }
  return ids
    .filter((id) => s.observations?.[id]?.id === id)
    .map((id) => s.observations[id])
    .filter((o) => {
      if (
        !o ||
        o.scoutId !== s.scout.id ||
        o.playerId !== registration.playerId ||
        o.context !== "liveMatch" ||
        !o.matchId ||
        gameDateOrdinal(o) > evidenceCutoff
      )
        return false;
      const f = s.fixtures[o.matchId];
      if (!f?.played || f.id !== o.matchId || f.week !== o.week || getFixtureSeason(f) !== o.season) return false;
      const row = s.matchRatings?.[f.id]?.[o.playerId];
      return (
        (row?.playerId === o.playerId && row.fixtureId === f.id && (row.minutesPlayed ?? 0) > 0) ||
        !!o.eyeTestMarkIds?.length ||
        !!o.attributeReadings?.length
      );
    })
    .sort((a, b) => gameDateOrdinal(a) - gameDateOrdinal(b) || a.id.localeCompare(b.id))[0];
}

function discoverySource(s: GameState, registration: Registration, move: PlayerMovementEvent): FindSource | undefined {
  const agreement = s.finances?.agencyPlacementAgreements?.find(
    (a) => a.playerId === move.playerId && a.clubId === registration.clubId && a.movementId === move.id,
  );
  const staff = agreement?.staffOrigin;
  const employee = s.finances?.staffWorkProducts?.find(
    (p) =>
      p.playerId === move.playerId &&
      ((staff && p.id === staff.workProductId && p.employeeId === staff.employeeId) ||
        (registration.youth && p.youthRegistration?.movementId === move.id)),
  );
  const discovery = s.discoveryRecords?.find(
    (d) =>
      d.playerId === move.playerId &&
      (!d.scoutId || d.scoutId === s.scout.id) &&
      gameDateOrdinal({ season: d.discoveredSeason, week: d.discoveredWeek }) <= gameDateOrdinal(move),
  );
  const witnessed = !discovery && originalLiveObservation(s, registration);
  if (!staff && !employee && !discovery && !witnessed) return;
  const sighting =
    discovery &&
    Object.values(s.observations ?? {}).find(
      (o) =>
        o.playerId === move.playerId &&
        o.scoutId === s.scout.id &&
        o.season === discovery.discoveredSeason &&
        o.week === discovery.discoveredWeek,
    );
  const ground = sighting?.matchId ? s.fixtures[sighting.matchId] : undefined;
  const employeeId = staff?.employeeId ?? employee?.employeeId;
  const country = normalizeCountryKey(
    employee?.coverageCountry ??
      discovery?.discoveryCountry ??
      (discovery?.tournamentId ? s.youthTournaments?.[discovery.tournamentId]?.country : undefined) ??
      sighting?.regionalContext?.countryId ??
      sighting?.situation?.countryId ??
      (ground && s.leagues[ground.leagueId]?.country) ??
      (witnessed ? (witnessed.regionalContext?.countryId ?? witnessed.situation?.countryId) : undefined),
  );
  return {
    playerId: move.playerId,
    clubId: registration.clubId,
    sourceId: registration.sourceId,
    registrationId: move.id,
    ...(witnessed && { observationId: witnessed.id }),
    ...(employeeId && { employeeId, employeeName: staff?.employeeName ?? employee?.employeeName }),
    ...(country && { country }),
  };
}

function freshForm(season: number): VerifiedScoutFind["seasonForm"] {
  return { season, appearances: 0, minutes: 0, ratingTotal: 0, lastWeek: 0, lastFixtureIds: [] };
}

/** The original owner can loan the player out. A later purchase opens a new registration spell. */
function atOriginalClub(moves: PlayerMovementEvent[], registration: PlayerMovementEvent, matchDate: number): boolean {
  const owner = registration.toClubId;
  let loan: PlayerMovementEvent | undefined;
  for (const move of moves.slice(moves.indexOf(registration) + 1)) {
    if (gameDateOrdinal(move) > matchDate) continue;
    switch (move.type) {
      case "contractRenewal":
        break;
      case "loanStart":
        if (loan || move.fromClubId !== owner || !move.toClubId) return false;
        loan = move;
        break;
      case "loanRecall":
      case "loanReturn":
        if (
          !loan ||
          move.toClubId !== owner ||
          move.fromClubId !== loan.toClubId ||
          (loan.loanDealId && move.loanDealId && loan.loanDealId !== move.loanDealId)
        )
          return false;
        loan = undefined;
        break;
      default:
        return false;
    }
  }
  return !loan;
}

/** Credit a player once on a later dated, competitive team sheet; unknown discovery geography stays unknown. */
export function settleSuccessfulFinds(
  before: GameState,
  state: GameState,
  fixturesPlayed: TickResult["fixturesPlayed"],
): GameState {
  const date = { season: before.currentSeason, week: before.currentWeek },
    now = gameDateOrdinal(date);
  const previousWinners = new Set((state.finances?.awards ?? [])
    .filter((award) => award.type === "discoveryOfYear" && award.season < date.season)
    .map((award) => award.playerId));
  const placements = registrations(state).filter((r) => {
    const player = before.players?.[r.playerId];
    return (
      gameDateOrdinal(r.registered) < now &&
      player?.clubId === r.clubId &&
      !player.onLoan &&
      (!player.contractClubId || player.contractClubId === r.clubId) &&
      !previousWinners.has(r.playerId)
    );
  });
  if (!placements.length) return state;
  const hosts = new Set(placements.map((r) => r.clubId));
  const sheets = officialSheets(before, { fixturesPlayed }, false, hosts);
  if (!sheets.size) return state;
  const movesByPlayer = new Map<string, PlayerMovementEvent[]>();
  for (const r of placements) movesByPlayer.set(r.playerId, []);
  // The tick can also settle deals after its fixtures. Use the registration history at kickoff.
  for (const m of before.playerMovementHistory ?? []) movesByPlayer.get(m.playerId)?.push(m);
  let scout = state.scout;
  const messages: InboxMessage[] = [];
  for (const registration of placements) {
    const { playerId, clubId } = registration;
    let find = scout.verifiedFinds?.[playerId];
    const moves = movesByPlayer.get(playerId)!;
    const registered = gameDateOrdinal(registration.registered);
    const move = moves.find(
      (m) =>
        m.toClubId === clubId &&
        gameDateOrdinal(m) === registered &&
        (registration.youth
          ? m.type === "youthSigning"
          : m.id === registration.movementId && ["permanentTransfer", "freeAgentSigning", "loanBuyOption"].includes(m.type)),
    );
    if (!move || (find && find.registrationId !== move.id) || !atOriginalClub(moves, move, now))
      continue;
    for (const sheet of sheets.get(clubId) ?? []) {
      const row = hostRating(sheet, registration);
      if (!row || !Number.isFinite(row.rating) || row.rating < 1 || row.rating > 10) continue;
      const cup =
        sheet.fixture.continentalHostCountry &&
        before.continentalCompetitions?.find((c) => c.id === sheet.fixture.leagueId && c.season === date.season);
      if (sheet.fixture.continentalHostCountry && (!cup || !cup.squads[clubId]?.includes(playerId))) continue;
      if (!find) {
        const source = discoverySource(state, registration, move);
        if (!source) break;
        const player = before.players[playerId];
        find = {
          ...source,
          scoutId: scout.id,
          playerName: player.firstName + " " + player.lastName,
          clubName: state.clubs[clubId].name,
          firstAppearance: { ...date, fixtureId: sheet.fixture.id },
          seasonForm: freshForm(date.season),
        };
        const country = source.country;
        let countryReputations = scout.countryReputations;
        if (country) {
          const existing = countryReputations?.[country] ?? {
            country,
            familiarity: 0,
            contactCount: 0,
            reportsSubmitted: 0,
            successfulFinds: 0,
          };
          countryReputations = {
            ...countryReputations,
            [country]: { ...existing, successfulFinds: existing.successfulFinds + 1 },
          };
        }
        const specialist =
          scout.primarySpecialization === "youth"
            ? registration.youth
            : scout.primarySpecialization === "firstTeam"
              ? !registration.youth
              : scout.primarySpecialization === "regional"
                ? !!country
                : scout.primarySpecialization === "data" &&
                  state.reports?.[registration.sourceId]?.seniorMinutesForecast === "debut";
        const standing = scout.specializationReputation ?? 0;
        const specializationReputation = specialist ? Math.min(100, standing + 1) : standing;
        scout = {
          ...scout,
          countryReputations,
          successfulFinds: (scout.successfulFinds ?? 0) + 1,
          specializationReputation,
        };
        messages.push({
          id: "verified-find:" + scout.id + "/" + playerId,
          week: date.week,
          season: date.season,
          type: "feedback",
          title: "Confirmed find · " + find.playerName,
          body:
            find.playerName +
            " played " +
            row.minutesPlayed +
            " minutes for " +
            find.clubName +
            ". Your placement is now a confirmed find." +
            (find.employeeName ? " " + find.employeeName + " sourced the player." : "") +
            (specializationReputation > standing
              ? " Your professional standing in " +
                scout.primarySpecialization.replace("firstTeam", "first-team scouting") +
                " rose by " +
                (specializationReputation - standing) +
                "."
              : ""),
          relatedId: playerId,
          relatedEntityType: "player",
          read: false,
          actionRequired: false,
        });
      }
      if (date.season < find.seasonForm.season) break;
      const form = find.seasonForm.season === date.season ? find.seasonForm : freshForm(date.season);
      if (date.week < form.lastWeek || (date.week === form.lastWeek && form.lastFixtureIds.includes(sheet.fixture.id)))
        continue;
      const seasonForm = {
        season: date.season,
        appearances: form.appearances + 1,
        minutes: form.minutes + row.minutesPlayed!,
        ratingTotal: form.ratingTotal + row.rating,
        lastWeek: date.week,
        lastFixtureIds: [...(date.week === form.lastWeek ? form.lastFixtureIds : []), sheet.fixture.id],
      };
      const averageRating = seasonForm.ratingTotal / seasonForm.appearances;
      find = {
        ...find,
        seasonForm,
        // Each season needs a fresh run. Keep the latest qualifying spell even
        // if a subsequent appearance takes the running average below the mark.
        awardEvidence: find.awardEvidence?.season === date.season ? find.awardEvidence : undefined,
        ...(seasonForm.appearances >= 5 &&
          seasonForm.minutes >= SUSTAINED_SENIOR_MINUTES &&
          averageRating >= 7.2 && {
            awardEvidence: {
              ...date,
              fixtureId: sheet.fixture.id,
              appearances: seasonForm.appearances,
              minutes: seasonForm.minutes,
              averageRating,
            },
          }),
      };
      scout = { ...scout, verifiedFinds: { ...scout.verifiedFinds, [playerId]: find } };
    }
  }
  return scout === state.scout
    ? state
    : { ...state, scout, ...(messages.length && { inbox: [...(state.inbox ?? []), ...messages] }) };
}
