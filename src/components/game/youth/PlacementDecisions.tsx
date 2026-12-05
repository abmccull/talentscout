"use client";

import { useMemo, useRef, useState } from "react";
import type { GameState, YouthRecruitmentBrief } from "@/engine/core/types";
import { candidateWatches, describeCandidateWatch, employerVacancyCandidates, getDirectorPreference, isLiveEmployerVacancy, type VacancyChoice } from "@/engine/youth/employerVacancy";
import { getPlacementPitchOptions } from "@/engine/youth/placement";
import { ClubPathwayHistory } from "./PlacementAftercare";
import { PlacementAgreementChoices } from "../agency/PlacementAgreementChoices";
import { getProspectOffers } from "@/engine/youth/placementOffers";
import { useGameStore } from "@/stores/gameStore";
import { RoleDemandLine, RoleRecommendationCondition } from "../calendar/RoleRecommendationCondition";
import { roleReplyText } from "@/engine/finance/vacancyRoleCondition";
import { Button } from "@/components/ui/button";
import { TrialReturnRead } from "../calendar/TrialReturnRead";
import { TrialReturnReceiptNote } from "../calendar/TrialReturnReceipt";
import { TrialRoleCase } from "../calendar/TrialRoleCase";
import { normalizeAcademyRecruitmentBrief } from "@/engine/youth/recruitmentBriefs";

const priorityText = { minutes: "a route to first-team minutes", coaching: "quality of coaching", home: "staying close to home" };

function OfferComparison({ state, youthId }: { state: GameState; youthId: string }) {
  const advise = useGameStore(s => s.adviseYouthPlacement);
  const chooseTerms = useGameStore(s => s.chooseYouthAgencyTerms);
  const youth = state.unsignedYouth[youthId];
  const offers = getProspectOffers(state, youthId);
  if (!youth || !offers.length) return null;
  const name = youth.player.firstName + " " + youth.player.lastName;
  const advice = offers.find(report => report.offer.advice)?.offer.advice;
  const favored = offers.find(offer => advice?.kind === "recommend" && offer.id === advice.offerId);
  return <section aria-label={name + " placement offers"} className="space-y-3 border-y border-[var(--border)] py-5">
    <h2 className="font-editorial text-2xl">{name} · Placement offers</h2>
    <p className="text-sm">The family prioritizes {priorityText[offers[0].offer.priority]}. Give your advice before the next weekly decision.</p>
    <div className="grid gap-4 sm:grid-cols-2">
      {offers.map(({ id, targetClubId, offer }) => {
        const club = state.clubs[targetClubId]?.name ?? "Recruiting club";
        const t = offer.terms;
        return <article key={id} className="border-l-2 border-[var(--border)] pl-3">
          <h3 className="font-semibold">{club}</h3>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt>Route</dt><dd>{t.route === "seniorBench" ? "Senior bench pathway" : "Academy development"} · {t.position}</dd>
            <dt>Competition</dt><dd>{t.competingPlayers} at this position</dd>
            <dt>Academy coaching</dt><dd>{t.coachingRating}</dd>
            <dt>Senior minutes</dt><dd>{t.expectedMinutes} projected in season {t.targetSeason}</dd>
            <dt>Location</dt><dd>{t.domestic ? "Home country" : "International move"}</dd>
            <dt>Support</dt><dd>{t.support}</dd>
            <dt>Terms</dt><dd>£{t.wage.toLocaleString("en-GB")}/week · pathway review after one season</dd>
            <dt>Expires</dt><dd>Season {offer.expiresSeason}, week {offer.expiresWeek}</dd>
          </dl>
          <ClubPathwayHistory state={state} clubId={targetClubId} />
          {state.scout.careerPath === "independent" && offer.agencyTerms && <PlacementAgreementChoices state={state} sourceId={id} clubName={club}
            quotes={offer.agencyTerms.quotes} selected={offer.agencyTerms.selected} onChoose={choice => chooseTerms(id, choice)} />}
          {offer.agencyTerms === null && <p className="my-2 text-sm text-[var(--muted-foreground)]">The club offers this pathway without an agency fee.</p>}
          <Button variant="outline" className="mt-2" disabled={favored?.id === id}
            onClick={() => advise(youthId, { kind: "recommend", offerId: id })}>Recommend {club}</Button>
        </article>;
      })}
    </div>
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={advice?.kind === "wait"} onClick={() => advise(youthId, { kind: "wait" })}>Advise waiting</Button>
      <Button variant="outline" disabled={advice?.kind === "decline"} onClick={() => advise(youthId, { kind: "decline" })}>Advise against all offers</Button>
    </div>
    <p aria-live="polite" className="text-sm text-[var(--muted-foreground)]">{favored ? "You recommended " + state.clubs[favored.targetClubId]?.name + "." : advice?.kind === "wait" ? "You advised the family to wait." : advice?.kind === "decline" ? "You advised against these offers." : "The prospect and family make the final decision."}</p>
  </section>;
}

function AcademyVacancy({ state, brief }: { state: GameState; brief: YouthRecruitmentBrief }) {
  const [condition,setCondition] = useState("");
  const [selected, setSelected] = useState(brief.employerChoice?.playerId ?? "");
  const [comparisonId, setComparisonId] = useState("");
  const [citation, setCitation] = useState(brief.employerChoice?.citedObservationId ?? "");
  const choose = useGameStore(s => s.chooseAcademyCandidate);
  const candidatePicker = useRef<HTMLSelectElement>(null);
  const candidates = useMemo(() => employerVacancyCandidates(state, brief), [state, brief]);
  const caseCandidates = useMemo(() => candidates.map(({ player }) => ({ id: player.id, name: player.firstName + " " + player.lastName })), [candidates]);
  const preferred = getDirectorPreference(brief, candidates);
  const candidate = candidates.find(youth => youth.player.id === (selected || preferred?.player.id));
  const candidateId = candidate?.player.id;
  const comparison = candidates.find(youth => youth.player.id === comparisonId && youth.player.id !== candidateId);
  const challenging = Boolean(preferred && candidate && preferred.player.id !== candidateId);
  const watches = challenging && candidateId ? candidateWatches(state, candidateId) : [];
  const cited = watches.find(w => w.id === citation) ?? watches[0];
  const canPrepare = candidate && (Object.values(state.reports).some(report => report.playerId === candidateId && report.scoutId === state.scout.id)
    || Object.values(state.reflectionJournal ?? {}).some(entry => entry.evidenceCards?.some(card => card.playerId === candidateId)));
  const handle = (kind: VacancyChoice) => {
    if (kind !== "leaveOpen" && !candidate) return;
    choose(brief.id, kind, candidate?.player.id, kind === "recommend" ? cited?.id : undefined,
      kind === "recommend" || kind === "trial" ? condition || undefined : undefined);
    const store = useGameStore.getState();
    const current = store.gameState;
    const choice = current?.youthRecruitmentBriefs[brief.id]?.employerChoice;
    if (!current || !candidate || kind === "leaveOpen" || choice?.kind !== kind || choice.playerId !== candidate.player.id) return;
    if (kind === "recommend" && getPlacementPitchOptions(current, candidate.id)?.reportByClubId[brief.clubId]?.briefId !== brief.id) {
      store.startReport(candidate.player.id);
      return;
    }
    const type = kind === "trial" ? "academyTrialDay" : kind === "observe" ? "followUpSession" : "writePlacementReport";
    store.setPendingCalendarActivity({ type, targetId: candidate.player.id,
      label: candidate.player.firstName + " " + candidate.player.lastName });
    store.setScreen("calendar");
  };
  const decision = brief.employerChoice;
  const decisionName = candidates.find(youth => youth.player.id === decision?.playerId)?.player;
  return <section aria-label="Employer academy vacancy" className="space-y-3 border-y border-[var(--border)] py-5">
    <h2 className="font-editorial text-2xl">{state.clubs[brief.clubId]?.name} · Academy vacancy</h2>
    <p className="text-sm">One {brief.requiredPositions.join("/")} place. Your director reviews the recommendation before the family decides.</p>
    <RoleDemandLine demand={brief.roleDemand} />
    {decision?.roleCondition && <p role="status">{roleReplyText(decision.roleCondition)}</p>}
    {candidate && <RoleRecommendationCondition state={state} playerId={candidate.player.id} demand={brief.roleDemand} value={condition} onChange={setCondition} />}
    {preferred && <p className="text-sm">The director favors {preferred.player.firstName} {preferred.player.lastName}, who {preferred.reason}.</p>}
    {candidates.length > 0 ? <>
      <TrialReturnRead state={state} position={normalizeAcademyRecruitmentBrief(brief).targetPosition} candidates={caseCandidates}
        deadline={{season:brief.expiresSeason, week:brief.expiresWeek}} onReview={id => {
          setSelected(id); setCitation(""); setCondition(""); candidatePicker.current?.focus();
        }} />
      <label className="block text-sm">Candidates from your scouting record
        <select ref={candidatePicker} className="ml-2 min-h-11 max-w-full rounded bg-[var(--background)] px-2" value={candidate?.player.id ?? ""} onChange={e => { setSelected(e.target.value); setCitation(""); setCondition(""); }}>
          <option value="">Choose a prospect</option>
          {candidates.map(({ player }) => <option key={player.id} value={player.id}>{player.firstName} {player.lastName} · {player.age} · {player.position}</option>)}
        </select>
      </label>
      {candidate && candidates.length > 1 && <label className="block text-sm">Compare with
        <select className="ml-2 min-h-11 rounded bg-[var(--background)] px-2" value={comparison?.player.id ?? ""} onChange={e => setComparisonId(e.target.value)}>
          <option value="">Choose a second prospect</option>
          {candidates.filter(y => y.player.id !== candidateId).map(({ player }) => <option key={player.id} value={player.id}>{player.firstName} {player.lastName}</option>)}
        </select>
      </label>}
      {candidate && <div className="grid gap-3 sm:grid-cols-2">
        {[candidate, ...(comparison ? [comparison] : [])].map(({ player }) => {
          const trial = brief.employerTrials?.[player.id];
          return <div key={player.id} className="border-l-2 border-[var(--border)] pl-3 text-sm">
            <h3 className="font-semibold">{player.firstName} {player.lastName}</h3>
            <p>{player.age} · {player.position}</p>
            <TrialRoleCase state={state} playerId={player.id} name={player.firstName} position={normalizeAcademyRecruitmentBrief(brief).targetPosition} />
            {trial && <p>Coaches at {trial.ground} · S{trial.season} W{trial.week}. {trial.detail}</p>}
          </div>;
        })}
      </div>}
      {candidate && <Button variant="outline" onClick={() => {
        const store = useGameStore.getState();
        store.selectPlayer(candidate.player.id);
        store.setScreen("playerProfile");
      }}>Read candidate dossier</Button>}
      {challenging && (cited ? <details className="text-sm">
        <summary className="w-fit cursor-pointer py-2">Watch behind your recommendation · S{cited.season} W{cited.week}</summary>
        <p className="mb-2">The director will hear why you prefer this prospect. Your private notebook stays with you.</p>
        <label>Watch to cite
          <select className="block min-h-11 max-w-full bg-[var(--background)]" value={cited.id} onChange={e => setCitation(e.target.value)}>
            {watches.map(w => <option key={w.id} value={w.id}>{describeCandidateWatch(w)}</option>)}
          </select>
        </label>
      </details> : <p className="text-sm">You can put forward a different player. A firsthand watch gives the director something to weigh.</p>)}
      <div className="flex flex-wrap gap-2">
        <Button disabled={!canPrepare} onClick={() => handle("recommend")}>Prepare recommendation</Button>
        <Button variant="outline" disabled={!candidate} onClick={() => handle("trial")}>Plan a trial</Button>
        <Button variant="outline" disabled={!candidate} onClick={() => handle("observe")}>Watch again</Button>
      </div>
      {candidate && !canPrepare && <p className="text-sm text-[var(--muted-foreground)]">Record a watch before preparing this recommendation.</p>}
    </> : <p className="text-sm">Your scouting record has no eligible candidate for this position yet.</p>}
    <TrialReturnReceiptNote receipt={decision?.returnEvidence} />
    <Button variant="outline" onClick={() => handle("leaveOpen")}>Leave the place open</Button>
    {decision && <p aria-live="polite" className="text-sm">Week {decision.week} · {decision.kind === "leaveOpen" ? "Place left open" : ({ trial: "Trial requested", observe: "Another watch requested", recommend: "Recommendation in preparation" }[decision.kind])}{decisionName && " · " + decisionName.firstName + " " + decisionName.lastName}</p>}
  </section>;
}

export function PlacementDecisions({ state }: { state: GameState }) {
  const youthIds = new Set(Object.values(state.placementReports).filter(r => r.offer?.status === "open").map(r => r.unsignedYouthId));
  const briefs = state.scout.careerPath === "club" ? Object.values(state.youthRecruitmentBriefs).filter(brief => isLiveEmployerVacancy(state, brief)) : [];
  return <>{[...youthIds].map(id => <OfferComparison key={id} state={state} youthId={id} />)}
    {briefs.map(brief => <AcademyVacancy key={brief.id} state={state} brief={brief} />)}</>;
}
