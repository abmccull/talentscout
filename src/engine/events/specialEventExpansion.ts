/**
 * Expanded Special Scouting Event Deck (+25 bespoke events -> 36 total).
 *
 * Ensures a typical 6-season career (~8-10 special events) samples ~25% of
 * the deck instead of recycling the same small pool across playthroughs.
 */

import type { ScoutingSpecialEventDefinition } from "./specialEventTypes";

export const EXPANDED_SPECIAL_EVENTS: readonly ScoutingSpecialEventDefinition[] = [
  // ── Discovery (4) ──────────────────────────────────────────────────────────
  {
    id: "discovery-night-shift-keeper",
    category: "discovery",
    type: "lateBloomingSurprise",
    title: "The Night-Shift Goalkeeper",
    description: ({ playerName }) =>
      `A non-league coach swears ${playerName} has been dominating floodlit cup ties after working warehouse shifts. ` +
      "No data platform tracks their division, and their distribution is raw, yet the shot-stopping tape is startling.",
    deadlineWeeks: 2,
    defaultChoiceIndex: 1,
    baseWeight: 1.05,
    traitWeights: { "golden-generation": 1.4, "cautious-market": 1.3 },
    requires: "player",
    related: ({ playerId }) => [playerId].filter(Boolean) as string[],
    options: [
      {
        label: "Make the midweek trip yourself",
        effect: "investigate",
        knownTradeoffs: ["Costs immediate travel fatigue", "High standing upside if the eye test holds"],
        delayed: { weeks: 4, successChance: 0.64, metric: "reputation", successDelta: 8, failureDelta: -3, outcomeLabel: "night-shift scouting call" },
      },
      {
        label: "Request raw match clips first",
        effect: "ignore",
        knownTradeoffs: ["Preserves fatigue and schedule", "Risks another scout booking them first"],
        delayed: { weeks: 3, successChance: 0.65, metric: "specializationReputation", successDelta: 2, failureDelta: -2, outcomeLabel: "clip review verdict" },
      },
    ],
  },
  {
    id: "discovery-released-u19-rebound",
    category: "discovery",
    type: "hiddenGemVindication",
    title: "Released by a Giant, Hungry to Prove It",
    description: ({ playerName, clubName }) =>
      `${playerName} was just cut from a Category One academy for lacking height, and ${clubName} is hesitant to touch a rejected name. ` +
      "Your notes from last autumn showed elite spatial awareness.",
    deadlineWeeks: 2,
    defaultChoiceIndex: 1,
    baseWeight: 1.0,
    traitWeights: { "cautious-market": 1.4, "boom-bust-market": 1.2 },
    requires: "player",
    related: ({ playerId, clubId }) => [playerId, clubId].filter(Boolean) as string[],
    options: [
      {
        label: "Champion the rebound case",
        effect: "crossroadsAllIn",
        knownTradeoffs: ["Goes against consensus academy grading", "Huge credibility boost if they thrive"],
        delayed: { weeks: 6, successChance: 0.58, metric: "reputation", successDelta: 10, failureDelta: -6, outcomeLabel: "released-prospect gamble" },
        memory: { actor: "board", successValence: 60, failureValence: -45, successTags: ["hiddenGem", "vindication"], failureTags: ["accountability"] },
      },
      {
        label: "Propose a short trial check",
        effect: "crossroadsCoalition",
        knownTradeoffs: ["Lower downside exposure", "Modest credit if signed"],
        delayed: { weeks: 4, successChance: 0.76, metric: "clubTrust", successDelta: 5, failureDelta: -1, outcomeLabel: "low-risk trial check" },
      },
    ],
  },
  {
    id: "discovery-rain-delayed-trial",
    category: "discovery",
    type: "exclusiveTip",
    title: "Waterlogged Pitch, Half the Scouts Leave",
    description: ({ playerName, contactName }) =>
      `A regional showcase featuring ${playerName} has been pushed back three hours by standing water. ` +
      `${contactName} texts that half the club scouts have already driven home.`,
    deadlineWeeks: 1,
    defaultChoiceIndex: 1,
    baseWeight: 1.0,
    traitWeights: { "scout-wars": 1.35, "golden-generation": 1.3 },
    requires: "contact",
    related: ({ playerId, contactId }) => [playerId, contactId].filter(Boolean) as string[],
    options: [
      {
        label: "Wait out the storm pitch-side",
        effect: "investigate",
        knownTradeoffs: ["Heavy fatigue hit", "Uncontested view and deeper contact respect"],
        delayed: { weeks: 3, successChance: 0.72, metric: "contactTrust", successDelta: 9, failureDelta: -2, outcomeLabel: "storm-delay persistence" },
        memory: { actor: "contact", successValence: 58, failureValence: -10, successTags: ["dedication", "fieldwork"], failureTags: ["fieldwork"] },
      },
      {
        label: "Head back and debrief by phone",
        effect: "ignore",
        knownTradeoffs: ["Protects your energy", "Misses the firsthand edge"],
        delayed: { weeks: 2, successChance: 0.8, metric: "fatigue", successDelta: -4, failureDelta: 0, outcomeLabel: "rest preserved" },
      },
    ],
  },
  {
    id: "discovery-amateur-cup-playmaker",
    category: "discovery",
    type: "debutBrilliance",
    title: "Sunday Cup Playmaker Steals the Headlines",
    description: ({ playerName, rivalName }) =>
      `Viral phone footage shows ${playerName} running rings around semi-pro defenders in a county cup tie. ` +
      `${rivalName} is already calling the player's manager to arrange a showcase.`,
    deadlineWeeks: 1,
    defaultChoiceIndex: 1,
    baseWeight: 0.95,
    traitWeights: { "boom-bust-market": 1.45, "scout-wars": 1.3 },
    requires: "player",
    related: ({ playerId, rivalId }) => [playerId, rivalId].filter(Boolean) as string[],
    options: [
      {
        label: "Move before the hype cools",
        effect: "rushReport",
        knownTradeoffs: ["Beats rival desks to the table", "Risk of overreacting to one viral afternoon"],
        delayed: { weeks: 5, successChance: 0.56, metric: "reputation", successDelta: 9, failureDelta: -7, outcomeLabel: "viral-cup verdict" },
      },
      {
        label: "Verify against tougher opposition first",
        effect: "crossroadsCoalition",
        knownTradeoffs: ["Safer evaluation discipline", "May lose first-mover access"],
        delayed: { weeks: 4, successChance: 0.75, metric: "specializationReputation", successDelta: 4, failureDelta: -1, outcomeLabel: "disciplined verification" },
      },
    ],
  },

  // ── Access (3) ─────────────────────────────────────────────────────────────
  {
    id: "access-regional-training-embargo",
    category: "access",
    type: "exclusiveAccess",
    title: "Closed-Door Training Ground Pass",
    description: ({ contactName, clubName }) =>
      `${contactName} can slip you onto the academy touchline at ${clubName} for an internal 11v11 scrimmage—provided you keep the entire visit off the record.`,
    deadlineWeeks: 1,
    defaultChoiceIndex: 1,
    baseWeight: 1.0,
    traitWeights: { "scout-wars": 1.3, "cautious-market": 1.2 },
    requires: "contact",
    related: ({ contactId, clubId }) => [contactId, clubId].filter(Boolean) as string[],
    options: [
      {
        label: "Accept the off-record pass",
        effect: "accessAttend",
        knownTradeoffs: ["Rare unguarded look at academy depth", "Creates a strict confidentiality obligation"],
        delayed: { weeks: 4, successChance: 0.7, metric: "specializationReputation", successDelta: 6, failureDelta: -4, outcomeLabel: "closed-door academy access" },
        obligation: { kind: "confidentiality", terms: "Keep the internal 11v11 scrimmage strictly off record.", dueWeeks: 6 },
      },
      {
        label: "Decline and stay on public fixtures",
        effect: "accessPass",
        knownTradeoffs: ["No political entanglement", "Forfeits insider look"],
        delayed: { weeks: 2, successChance: 1, metric: "reputation", successDelta: 1, failureDelta: 0, outcomeLabel: "clean public boundary" },
      },
    ],
  },
  {
    id: "access-academy-director-invitation",
    category: "access",
    type: "mentorOffer",
    title: "Invitation to the Regional Directors' Forum",
    description: ({ contactName }) =>
      `${contactName} invites you to present a 15-minute case study at a private regional directors' dinner. ` +
      "Speaking sharply could open doors across the league; missing the mark puts you under scrutiny.",
    deadlineWeeks: 2,
    defaultChoiceIndex: 1,
    baseWeight: 0.95,
    traitWeights: { "cautious-market": 1.3, "boom-bust-market": 1.2 },
    requires: "contact",
    related: ({ contactId }) => [contactId].filter(Boolean) as string[],
    options: [
      {
        label: "Present your sharpest methodology",
        effect: "accessAttend",
        knownTradeoffs: ["Costs prep fatigue", "Strong reputation & network trust payoff"],
        delayed: { weeks: 3, successChance: 0.72, metric: "reputation", successDelta: 7, failureDelta: -3, outcomeLabel: "directors' forum presentation" },
        memory: { actor: "contact", successValence: 50, failureValence: -22, successTags: ["credibility", "networking"], failureTags: ["credibility"] },
      },
      {
        label: "Attend quietly as a listener",
        effect: "crossroadsCoalition",
        knownTradeoffs: ["Safe relationship maintenance", "Modest personal spotlight"],
        delayed: { weeks: 3, successChance: 0.85, metric: "contactTrust", successDelta: 4, failureDelta: 0, outcomeLabel: "quiet forum networking" },
      },
    ],
  },
  {
    id: "access-private-analytics-feed",
    category: "access",
    type: "dataRevolution",
    title: "Beta Access to Youth Event-Data Feed",
    description: ({ clubName }) =>
      `A small startup is offering early beta access to automated U18 match tracking data around ${clubName}'s region in exchange for candid scouting feedback.`,
    deadlineWeeks: 2,
    defaultChoiceIndex: 1,
    baseWeight: 0.95,
    traitWeights: { "boom-bust-market": 1.35, "golden-generation": 1.25 },
    related: ({ clubId }) => [clubId].filter(Boolean) as string[],
    options: [
      {
        label: "Pilot the tracking feed",
        effect: "investigate",
        knownTradeoffs: ["Extra desk fatigue calibrating metrics", "Boosts modern scouting standing"],
        delayed: { weeks: 5, successChance: 0.68, metric: "specializationReputation", successDelta: 7, failureDelta: -2, outcomeLabel: "tracking-feed pilot" },
      },
      {
        label: "Stick to live eye-test workflow",
        effect: "accessPass",
        knownTradeoffs: ["Zero distraction from pitch time", "Misses potential analytics edge"],
        delayed: { weeks: 2, successChance: 1, metric: "fatigue", successDelta: -3, failureDelta: 0, outcomeLabel: "eye-test focus maintained" },
      },
    ],
  },

  // ── Ethics (3) ─────────────────────────────────────────────────────────────
  {
    id: "ethics-altered-medical-scan",
    category: "ethics",
    type: "agentDoubleDealing",
    title: "The Sanitized Medical Summary",
    description: ({ agentName, playerName }) =>
      `${agentName} hands you a glowing fitness summary for ${playerName}, quietly omitting an ankle surgery you already heard about from a local physio. ` +
      "Exposing it burns the agency bridge; glossing over it risks a disaster down the line.",
    deadlineWeeks: 1,
    defaultChoiceIndex: 0,
    baseWeight: 1.05,
    traitWeights: { "cautious-market": 1.4, "scout-wars": 1.25 },
    requiresAll: ["agent"],
    related: ({ agentId, playerId }) => [agentId, playerId].filter(Boolean) as string[],
    options: [
      {
        label: "Flag the missing surgical history",
        effect: "doubleDealExpose",
        knownTradeoffs: ["Protects club & career integrity", "Angers the player's agent"],
        delayed: { weeks: 4, successChance: 0.82, metric: "reputation", successDelta: 8, failureDelta: -2, outcomeLabel: "medical integrity check" },
        immediateRelationships: [{ actor: "agent", valence: -55, tags: ["confrontation", "medical"], metric: "relationship", metricDelta: -14 }],
      },
      {
        label: "Note it privately without confronting the agent",
        effect: "doubleDealLeverage",
        knownTradeoffs: ["Preserves agency channel", "Credibility hit if the omission leaks"],
        delayed: { weeks: 5, successChance: 0.45, metric: "clubTrust", successDelta: 3, failureDelta: -9, outcomeLabel: "private medical omission" },
      },
    ],
  },
  {
    id: "ethics-age-document-rumour",
    category: "ethics",
    type: "confidentialityDilemma",
    title: "Whispered Registration Irregularity",
    description: ({ playerName, contactName }) =>
      `${contactName} whispers an unverified rumor that ${playerName}'s youth registration paperwork was rushed across districts. ` +
      "Reporting unverified gossip could wreck a teenager's move; ignoring a real flaw could burn a client club.",
    deadlineWeeks: 2,
    defaultChoiceIndex: 1,
    baseWeight: 0.9,
    traitWeights: { "cautious-market": 1.35 },
    requires: "player",
    related: ({ playerId, contactId }) => [playerId, contactId].filter(Boolean) as string[],
    options: [
      {
        label: "Verify through official league channels first",
        effect: "doubleDealExpose",
        knownTradeoffs: ["Delays any quick recommendation", "Builds rock-solid due-diligence standing"],
        delayed: { weeks: 4, successChance: 0.8, metric: "reputation", successDelta: 6, failureDelta: -2, outcomeLabel: "registration due diligence" },
      },
      {
        label: "Dismiss unverified touchline gossip",
        effect: "ignore",
        knownTradeoffs: ["Keeps deal moving quickly", "Exposure if an audit later flags it"],
        delayed: { weeks: 5, successChance: 0.62, metric: "clubTrust", successDelta: 2, failureDelta: -7, outcomeLabel: "unverified-rumor audit" },
      },
    ],
  },
  {
    id: "ethics-rival-dossier-usb",
    category: "ethics",
    type: "contactBetrayal",
    title: "A Misplaced Rival Shortlist",
    description: ({ rivalName }) =>
      `After a crowded academy showcase, you discover ${rivalName}'s printed regional depth chart tucked inside a matchday programme left on your row.`,
    deadlineWeeks: 1,
    defaultChoiceIndex: 0,
    baseWeight: 0.95,
    traitWeights: { "scout-wars": 1.55 },
    requires: "rival",
    related: ({ rivalId }) => [rivalId].filter(Boolean) as string[],
    options: [
      {
        label: "Return it unread to reception",
        effect: "doubleDealExpose",
        knownTradeoffs: ["Earns quiet industry respect", "Gives up free competitor intel"],
        delayed: { weeks: 3, successChance: 0.9, metric: "reputation", successDelta: 5, failureDelta: 0, outcomeLabel: "professional integrity returned" },
        immediateRelationships: [{ actor: "rival", valence: 24, tags: ["respect", "integrity"], metric: "aggressiveness", metricDelta: -4 }],
      },
      {
        label: "Photograph the target list before returning it",
        effect: "doubleDealLeverage",
        knownTradeoffs: ["Immediate insight into rival priorities", "Severe reputation blow if caught"],
        delayed: { weeks: 4, successChance: 0.52, metric: "specializationReputation", successDelta: 7, failureDelta: -10, outcomeLabel: "copied rival shortlist" },
      },
    ],
  },

  // ── Media (3) ──────────────────────────────────────────────────────────────
  {
    id: "media-documentary-camera-crew",
    category: "media",
    type: "mediaInterview",
    title: "Documentary Crew Requests Pitch-Side Access",
    description: ({ journalistName }) =>
      `${journalistName} is producing a short feature on modern football scouting and wants to shadow you for a week. ` +
      "Strong visibility can raise your public profile, but contacts hate microphones near the touchline.",
    deadlineWeeks: 2,
    defaultChoiceIndex: 1,
    baseWeight: 0.95,
    traitWeights: { "boom-bust-market": 1.35 },
    requiresAll: ["journalist"],
    related: ({ journalistId }) => [journalistId].filter(Boolean) as string[],
    options: [
      {
        label: "Grant controlled interview access",
        effect: "journalistCooperate",
        knownTradeoffs: ["Public profile surge if well edited", "Some local contacts tighten up"],
        delayed: { weeks: 4, successChance: 0.66, metric: "reputation", successDelta: 7, failureDelta: -4, outcomeLabel: "documentary feature reception" },
        memory: { actor: "journalist", successValence: 52, failureValence: -20, successTags: ["media", "profile"], failureTags: ["media"] },
      },
      {
        label: "Keep the job strictly behind the curtain",
        effect: "journalistRefuse",
        knownTradeoffs: ["Protects confidential touchline relationships", "Forfeits public publicity"],
        delayed: { weeks: 3, successChance: 0.85, metric: "contactTrust", successDelta: 5, failureDelta: 0, outcomeLabel: "low-profile discretion" },
      },
    ],
  },
  {
    id: "media-local-columnist-profile",
    category: "media",
    type: "journalistExpose",
    title: "Local Columnist Asks About Your Biggest Miss",
    description: ({ journalistName, clubName }) =>
      `${journalistName} is writing a retrospective on recruitment around ${clubName} and asks for an honest quote about the hardest evaluation calls scouts get wrong.`,
    deadlineWeeks: 2,
    defaultChoiceIndex: 1,
    baseWeight: 0.9,
    traitWeights: { "cautious-market": 1.25 },
    requiresAll: ["journalist"],
    related: ({ journalistId, clubId }) => [journalistId, clubId].filter(Boolean) as string[],
    options: [
      {
        label: "Speak candidly about scouting uncertainty",
        effect: "journalistCooperate",
        knownTradeoffs: ["Builds mature credibility with peers", "Headline could oversimplify your quote"],
        delayed: { weeks: 3, successChance: 0.72, metric: "reputation", successDelta: 5, failureDelta: -3, outcomeLabel: "candid columnist feature" },
      },
      {
        label: "Decline comment politely",
        effect: "journalistRefuse",
        knownTradeoffs: ["Zero risk of misquotation", "Columnist moves on without you"],
        delayed: { weeks: 2, successChance: 1, metric: "clubTrust", successDelta: 1, failureDelta: 0, outcomeLabel: "media discipline" },
      },
    ],
  },
  {
    id: "media-social-clip-hype-wave",
    category: "media",
    type: "wonderkidPressure",
    title: "Social Highlight Clip Triggers Teen Hype Wave",
    description: ({ playerName }) =>
      `A 30-second nutmeg clip of ${playerName} just cleared half a million views overnight. ` +
      "Boards are asking why they aren't already signed, even though your live notes showed clear tactical gaps.",
    deadlineWeeks: 1,
    defaultChoiceIndex: 0,
    baseWeight: 1.0,
    traitWeights: { "boom-bust-market": 1.5, "golden-generation": 1.3 },
    requires: "player",
    related: ({ playerId }) => [playerId].filter(Boolean) as string[],
    options: [
      {
        label: "Write a calm reality-check memo",
        effect: "prodigyBestFit",
        knownTradeoffs: ["Resists short-term hype pressure", "Earn deep board respect if hype fades"],
        delayed: { weeks: 5, successChance: 0.74, metric: "clubTrust", successDelta: 7, failureDelta: -3, outcomeLabel: "anti-hype memo verdict" },
      },
      {
        label: "Ride the momentum to pitch early",
        effect: "rushReport",
        knownTradeoffs: ["Captures high market excitement", "Sharp credibility hit if raw flaws show"],
        delayed: { weeks: 5, successChance: 0.52, metric: "reputation", successDelta: 8, failureDelta: -6, outcomeLabel: "hype-wave pitch" },
      },
    ],
  },

  // ── Player Welfare (3) ─────────────────────────────────────────────────────
  {
    id: "welfare-exam-season-overload",
    category: "playerWelfare",
    type: "youthProdigyDilemma",
    title: "Exam Season vs. Showcase Invite",
    description: ({ playerName }) =>
      `${playerName}'s school exams collide directly with an invitation-only regional trial. ` +
      "Their parents ask whether skipping exams for one trial weekend is worth the risk.",
    deadlineWeeks: 1,
    defaultChoiceIndex: 0,
    baseWeight: 1.05,
    traitWeights: { "golden-generation": 1.35, "cautious-market": 1.25 },
    requires: "player",
    related: ({ playerId }) => [playerId].filter(Boolean) as string[],
    options: [
      {
        label: "Back school exams and arrange a later watch",
        effect: "prodigyBestFit",
        knownTradeoffs: ["Delays short-term exposure", "Deep lasting trust with family and schools"],
        delayed: { weeks: 5, successChance: 0.82, metric: "reputation", successDelta: 6, failureDelta: -1, outcomeLabel: "exam-first safeguarding" },
        memory: { actor: "family", successValence: 68, failureValence: 10, successTags: ["welfare", "trust"], failureTags: ["welfare"] },
      },
      {
        label: "Push for the trial weekend anyway",
        effect: "prodigyOwnClub",
        knownTradeoffs: ["Immediate showcase visibility", "Family friction if the trial stalls"],
        delayed: { weeks: 4, successChance: 0.5, metric: "specializationReputation", successDelta: 5, failureDelta: -6, outcomeLabel: "trial-over-exams push" },
        memory: { actor: "family", successValence: 22, failureValence: -55, successTags: ["ambition"], failureTags: ["pressure", "welfare"] },
      },
    ],
  },
  {
    id: "welfare-relocation-homesickness",
    category: "playerWelfare",
    type: "playerHomesick",
    title: "Relocation Strain on a Young Placement",
    description: ({ playerName, clubName }) =>
      `Word reaches you that ${playerName} is struggling to settle in host-family digs three hours from home after moving toward ${clubName}. ` +
      "Stepping in costs a working day; leaving it strictly to the club risks their form collapsing.",
    deadlineWeeks: 2,
    defaultChoiceIndex: 0,
    baseWeight: 0.95,
    traitWeights: { "cautious-market": 1.3 },
    requires: "player",
    related: ({ playerId, clubId }) => [playerId, clubId].filter(Boolean) as string[],
    options: [
      {
        label: "Visit and coordinate a family support plan",
        effect: "prodigyBestFit",
        knownTradeoffs: ["Costs immediate scout energy", "Protects development and family loyalty"],
        delayed: { weeks: 4, successChance: 0.8, metric: "reputation", successDelta: 6, failureDelta: -1, outcomeLabel: "relocation support follow-through" },
      },
      {
        label: "Leave pastoral care to the club",
        effect: "prodigyNeutral",
        knownTradeoffs: ["Preserves your weekly schedule", "Reputation risk if the move unravels"],
        delayed: { weeks: 4, successChance: 0.55, metric: "clubTrust", successDelta: 1, failureDelta: -5, outcomeLabel: "hands-off pastoral outcome" },
      },
    ],
  },
  {
    id: "welfare-parent-agent-pressure",
    category: "playerWelfare",
    type: "agentDeception",
    title: "Unsolicited Representation Offer at Sixteen",
    description: ({ playerName, agentName }) =>
      `${agentName} is urging ${playerName}'s parents to sign an aggressive representation mandate immediately. ` +
      "The family calls you quietly asking for an unbiased second opinion.",
    deadlineWeeks: 1,
    defaultChoiceIndex: 0,
    baseWeight: 1.0,
    traitWeights: { "scout-wars": 1.3, "boom-bust-market": 1.25 },
    requiresAll: ["agent"],
    related: ({ playerId, agentId }) => [playerId, agentId].filter(Boolean) as string[],
    options: [
      {
        label: "Advise independent legal review first",
        effect: "prodigyBestFit",
        knownTradeoffs: ["Builds fierce family trust", "Cools relationship with the agent"],
        delayed: { weeks: 4, successChance: 0.84, metric: "reputation", successDelta: 6, failureDelta: -1, outcomeLabel: "family welfare advice" },
        immediateRelationships: [{ actor: "agent", valence: -38, tags: ["boundary", "family"], metric: "relationship", metricDelta: -10 }],
      },
      {
        label: "Stay neutral to preserve agency access",
        effect: "prodigyNeutral",
        knownTradeoffs: ["Keeps agent relationship smooth", "Family remembers your hesitation"],
        delayed: { weeks: 3, successChance: 0.65, metric: "contactTrust", successDelta: 2, failureDelta: -3, outcomeLabel: "neutral representation stance" },
      },
    ],
  },

  // ── Market Shock (3) ───────────────────────────────────────────────────────
  {
    id: "market-sponsor-pullout-bargain",
    category: "marketShock",
    type: "clubFinancialTrouble",
    title: "Local Sponsor Collapse Opens a Quiet Window",
    description: ({ clubName, playerName }) =>
      `A regional sponsor exit has squeezed ${clubName}'s youth budget overnight. ` +
      `Two academy talents including ${playerName} could be prised away early—or you can help stabilize a trusted local partner.`,
    deadlineWeeks: 2,
    defaultChoiceIndex: 1,
    baseWeight: 1.0,
    traitWeights: { "boom-bust-market": 1.45, "cautious-market": 1.3 },
    related: ({ clubId, playerId }) => [clubId, playerId].filter(Boolean) as string[],
    options: [
      {
        label: "Move decisively on undervalued targets",
        effect: "rushReport",
        knownTradeoffs: ["High upside on discounted talent", "Local club staff remember opportunistic raids"],
        delayed: { weeks: 5, successChance: 0.65, metric: "specializationReputation", successDelta: 8, failureDelta: -4, outcomeLabel: "distressed-market move" },
      },
      {
        label: "Respect the club's rebuild window",
        effect: "restructureAccept",
        knownTradeoffs: ["Deepens long-term institutional trust", "Forfeits short-term bargain"],
        delayed: { weeks: 4, successChance: 0.82, metric: "clubTrust", successDelta: 6, failureDelta: 0, outcomeLabel: "partner goodwill preserved" },
      },
    ],
  },
  {
    id: "market-deadline-panic-offer",
    category: "marketShock",
    type: "budgetCut",
    title: "48-Hour Deadline Mandate",
    description: ({ clubName, playerName }) =>
      `With an injury wrecking their depth chart, ${clubName} demands a yes-or-no verdict on ${playerName} inside 48 hours—even though you've only watched them once.`,
    deadlineWeeks: 1,
    defaultChoiceIndex: 1,
    baseWeight: 1.05,
    traitWeights: { "boom-bust-market": 1.4, "scout-wars": 1.2 },
    requires: "player",
    related: ({ clubId, playerId }) => [clubId, playerId].filter(Boolean) as string[],
    options: [
      {
        label: "Deliver a decisive green light now",
        effect: "rushReport",
        knownTradeoffs: ["Solves the club's immediate panic", "Heavy credibility blow if the thin read misses"],
        delayed: { weeks: 6, successChance: 0.5, metric: "reputation", successDelta: 10, failureDelta: -8, outcomeLabel: "48-hour emergency call" },
      },
      {
        label: "Flag the evidence gap and refuse to rubber-stamp",
        effect: "restructureResist",
        knownTradeoffs: ["Protects long-term accuracy record", "Frustrates impatient directors short-term"],
        delayed: { weeks: 4, successChance: 0.78, metric: "clubTrust", successDelta: 6, failureDelta: -3, outcomeLabel: "evidence-standard defense" },
      },
    ],
  },
  {
    id: "market-cross-border-rule-change",
    category: "marketShock",
    type: "transferRuleChange",
    title: "Youth Compensation Tariff Revision",
    description: ({ clubName }) =>
      `League regulators have revised cross-division youth training compensation tariffs affecting clubs like ${clubName}. ` +
      "Adjusting your shortlist early rewards proactive desks; waiting keeps your current plan intact.",
    deadlineWeeks: 2,
    defaultChoiceIndex: 1,
    baseWeight: 0.9,
    traitWeights: { "cautious-market": 1.35, "boom-bust-market": 1.25 },
    related: ({ clubId }) => [clubId].filter(Boolean) as string[],
    options: [
      {
        label: "Re-brief contacts on new compensation math",
        effect: "crossroadsCoalition",
        knownTradeoffs: ["Costs administrative energy", "Positions you ahead of regulatory curve"],
        delayed: { weeks: 4, successChance: 0.76, metric: "specializationReputation", successDelta: 6, failureDelta: -1, outcomeLabel: "regulatory adaptation" },
      },
      {
        label: "Keep focus strictly on pitch talent",
        effect: "ignore",
        knownTradeoffs: ["Zero admin distraction", "No regulatory advisory credit"],
        delayed: { weeks: 2, successChance: 1, metric: "fatigue", successDelta: -2, failureDelta: 0, outcomeLabel: "pitch-first focus" },
      },
    ],
  },

  // ── Rival Conflict (3) ─────────────────────────────────────────────────────
  {
    id: "rival-touchline-seat-squeeze",
    category: "rivalConflict",
    type: "rivalRecruitment",
    title: "Rival Network Locks Down Showcase Accreditation",
    description: ({ rivalName, contactName }) =>
      `${rivalName}'s agency sponsored the local tournament programme and quietly restricted rival scout passes. ` +
      `${contactName} can still get you in through the academy gate if you ask.`,
    deadlineWeeks: 1,
    defaultChoiceIndex: 0,
    baseWeight: 1.0,
    traitWeights: { "scout-wars": 1.6 },
    requires: "rival",
    related: ({ rivalId, contactId }) => [rivalId, contactId].filter(Boolean) as string[],
    options: [
      {
        label: "Call in the academy-gate favour",
        effect: "agentContest",
        knownTradeoffs: ["Breaks rival monopoly on the venue", "Spends goodwill with your contact"],
        delayed: { weeks: 4, successChance: 0.72, metric: "specializationReputation", successDelta: 7, failureDelta: -3, outcomeLabel: "venue-access pushback" },
      },
      {
        label: "Pivot to an uncrowded regional pitch instead",
        effect: "rivalCeasefire",
        knownTradeoffs: ["Avoids direct friction", "Lets rival dominate the main showcase"],
        delayed: { weeks: 3, successChance: 0.78, metric: "reputation", successDelta: 3, failureDelta: -1, outcomeLabel: "quiet-venue pivot" },
      },
    ],
  },
  {
    id: "rival-poach-local-contact",
    category: "rivalConflict",
    type: "rivalClubPoach",
    title: "Rival Desk Courts Your Best Local Tipster",
    description: ({ rivalName, contactName }) =>
      `${rivalName} has been taking ${contactName} to hospitality suites every Saturday, angling for exclusive first call on their district's youth leads.`,
    deadlineWeeks: 2,
    defaultChoiceIndex: 0,
    baseWeight: 1.05,
    traitWeights: { "scout-wars": 1.55 },
    requiresAll: ["contact", "rival"],
    related: ({ rivalId, contactId }) => [rivalId, contactId].filter(Boolean) as string[],
    options: [
      {
        label: "Reinforce your partnership with transparent credit",
        effect: "employeeCredit",
        knownTradeoffs: ["Costs time and shared limelight", "Locks in durable contact loyalty"],
        delayed: { weeks: 4, successChance: 0.78, metric: "contactTrust", successDelta: 10, failureDelta: -4, outcomeLabel: "contact retention outcome" },
        memory: { actor: "contact", successValence: 62, failureValence: -28, successTags: ["loyalty", "partnership"], failureTags: ["poaching"] },
      },
      {
        label: "Let the contact choose freely without bidding",
        effect: "rivalCeasefire",
        knownTradeoffs: ["Keeps dignity intact", "Risk losing first-call tips"],
        delayed: { weeks: 4, successChance: 0.48, metric: "contactTrust", successDelta: 3, failureDelta: -9, outcomeLabel: "uncontested tipster drift" },
      },
    ],
  },
  {
    id: "rival-joint-showcase-truce",
    category: "rivalConflict",
    type: "scoutingConference",
    title: "Informal Information-Sharing Truce",
    description: ({ rivalName }) =>
      `Over motorway service-station coffee, ${rivalName} proposes a narrow truce: swap verified injury red flags across districts while competing fiercely on upside calls.`,
    deadlineWeeks: 2,
    defaultChoiceIndex: 1,
    baseWeight: 0.9,
    traitWeights: { "scout-wars": 1.4, "cautious-market": 1.25 },
    requires: "rival",
    related: ({ rivalId }) => [rivalId].filter(Boolean) as string[],
    options: [
      {
        label: "Agree to narrow medical-warning swaps",
        effect: "boundaryTrade",
        knownTradeoffs: ["Reduces blind-spot medical traps", "Rival learns which fixtures you're covering"],
        delayed: { weeks: 5, successChance: 0.68, metric: "specializationReputation", successDelta: 6, failureDelta: -4, outcomeLabel: "rival medical-intel truce" },
      },
      {
        label: "Keep all notes strictly proprietary",
        effect: "agentContest",
        knownTradeoffs: ["Zero operational leakage", "Rival rivalry stays sharp"],
        delayed: { weeks: 3, successChance: 0.8, metric: "reputation", successDelta: 3, failureDelta: -1, outcomeLabel: "independent desk discipline" },
      },
    ],
  },

  // ── Career Politics (3) ────────────────────────────────────────────────────
  {
    id: "politics-head-scout-realignment",
    category: "careerPolitics",
    type: "scoutingDeptRestructure",
    title: "Recruitment Department Philosophy Clash",
    description: ({ clubName }) =>
      `Inside ${clubName}, traditional eye-test scouts and newly hired analytics staff are clashing over which prospects deserve final-round trial places. Both sides want your endorsement.`,
    deadlineWeeks: 2,
    defaultChoiceIndex: 1,
    baseWeight: 1.0,
    traitWeights: { "cautious-market": 1.35, "boom-bust-market": 1.25 },
    related: ({ clubId }) => [clubId].filter(Boolean) as string[],
    options: [
      {
        label: "Broker a blended eye-test + data protocol",
        effect: "crossroadsCoalition",
        knownTradeoffs: ["Takes diplomacy and extra work", "Strong institutional leadership credit"],
        delayed: { weeks: 5, successChance: 0.76, metric: "clubTrust", successDelta: 8, failureDelta: -2, outcomeLabel: "blended scouting protocol" },
      },
      {
        label: "Back pure live-observation authority",
        effect: "restructureResist",
        knownTradeoffs: ["Wins traditionalist allies", "Risks alienating modern boards"],
        delayed: { weeks: 5, successChance: 0.6, metric: "reputation", successDelta: 7, failureDelta: -5, outcomeLabel: "traditionalist alignment" },
      },
    ],
  },
  {
    id: "politics-manager-tactical-veto",
    category: "careerPolitics",
    type: "boardroomCoup",
    title: "First-Team Manager Vetoes a Technical Prodigy",
    description: ({ clubName, playerName }) =>
      `${clubName}'s manager wants ready-made physicality right now and privately dismissed your report on ${playerName} as "too slight for winter football." The academy director still believes in them.`,
    deadlineWeeks: 2,
    defaultChoiceIndex: 1,
    baseWeight: 1.0,
    traitWeights: { "golden-generation": 1.35, "cautious-market": 1.3 },
    requires: "player",
    related: ({ clubId, playerId }) => [clubId, playerId].filter(Boolean) as string[],
    options: [
      {
        label: "Defend the long-term ceiling on the record",
        effect: "crossroadsAllIn",
        knownTradeoffs: ["Friction with the first-team manager", "Major board & academy standing if the player breaks out"],
        delayed: { weeks: 6, successChance: 0.6, metric: "reputation", successDelta: 10, failureDelta: -6, outcomeLabel: "manager-veto stand" },
      },
      {
        label: "Reframe the player as a 24-month development loan",
        effect: "crossroadsCoalition",
        knownTradeoffs: ["Preserves manager harmony", "Slower pathway for the prospect"],
        delayed: { weeks: 5, successChance: 0.78, metric: "clubTrust", successDelta: 6, failureDelta: -1, outcomeLabel: "development-loan compromise" },
      },
    ],
  },
  {
    id: "politics-board-audit-back-catalog",
    category: "careerPolitics",
    type: "scoutingAwardNomination",
    title: "End-of-Cycle Recruitment Audit",
    description: ({ clubName }) =>
      `An external recruitment consultant reviewing ${clubName}'s pipeline asks to audit your old passes alongside your hits to calibrate how well you spot risk.`,
    deadlineWeeks: 2,
    defaultChoiceIndex: 0,
    baseWeight: 0.95,
    traitWeights: { "cautious-market": 1.4, "boom-bust-market": 1.2 },
    related: ({ clubId }) => [clubId].filter(Boolean) as string[],
    options: [
      {
        label: "Open the full notebook—hits and misses alike",
        effect: "crossroadsCoalition",
        knownTradeoffs: ["Exposes past misreads to scrutiny", "High trust payoff for intellectual honesty"],
        delayed: { weeks: 4, successChance: 0.78, metric: "reputation", successDelta: 8, failureDelta: -3, outcomeLabel: "open-notebook audit" },
        memory: { actor: "board", successValence: 56, failureValence: -18, successTags: ["accountability", "audit"], failureTags: ["audit"] },
      },
      {
        label: "Share only completed formal recommendations",
        effect: "crossroadsWalkAway",
        knownTradeoffs: ["Protects private working notes", "Looks guarded to the review panel"],
        delayed: { weeks: 3, successChance: 0.72, metric: "clubTrust", successDelta: 2, failureDelta: -3, outcomeLabel: "formal-files-only audit" },
      },
    ],
  },
];
