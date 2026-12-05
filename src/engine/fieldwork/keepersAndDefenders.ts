import type { BriefEntry, ProblemEntry } from "./footballTypes";

export const keepersAndDefenders: Record<string, { brief: BriefEntry; problems: readonly ProblemEntry[] }> = {
  "gk-stopper": {
    brief: {
      briefId: "gk-stopper", brief: "Shot stopper", position: "GK",
      roles: ["shotStopper"], trait: "staysBack", skill: "positioning",
      nextTest: "Record where the keeper set their feet relative to the strike. Watch a similar shot through traffic.",
    },
    problems: [
      {
        id: "gk-stopper-screened-shot", phase: "box",
        partners: ["CB"], opponents: ["ST","CAM"],
        formats: ["eleven"], questions: ["keeperHandling"],
        opening: "A low ball comes through a crowded box.",
        partner: "The nearest defender moves across the keeper's sightline.",
        opponent: "The attacker takes the ball before the defender can close.",
        resolutions: [
          { decision: "The keeper takes a short step out from behind the screen and sets both feet.", consequence: "The keeper gets behind the ball as it arrives." },
          { decision: "The keeper stays behind the screen until the ball emerges.", consequence: "The keeper is still stepping across when the ball arrives." },
        ],
      },
      {
        id: "gk-stopper-cutback-set", phase: "box",
        partners: ["CB","LB","RB"], opponents: ["ST","CAM"],
        formats: ["eleven","smallSided"], questions: ["keeperHandling"],
        opening: "The ball is cut back from the byline.",
        partner: "The covering defender guards the pass across the goalmouth.",
        opponent: "The attacker opens their body towards the near post.",
        resolutions: [
          { decision: "The keeper stops following the passer and sets for the receiver.", consequence: "The near-post angle is covered before the strike." },
          { decision: "The keeper takes another step towards the byline.", consequence: "The near post is open as the receiver strikes." },
        ],
      },
    ],
  },
  "gk-area": {
    brief: {
      briefId: "gk-area", brief: "Penalty-area keeper", position: "GK",
      roles: ["shotStopper","sweeper"], trait: "staysBack", skill: "anticipation",
      nextTest: "A clean claim supplies evidence. Staying home here leaves reach unresolved. Watch a delivery that lands between keeper and defender.",
    },
    problems: [
      {
        id: "gk-area-inswing-crowd", phase: "restart",
        partners: ["CB"], opponents: ["ST","CB"],
        formats: ["eleven"], questions: ["trial-GK"],
        opening: "An inswinging corner drops into a crowd.",
        partner: "The near defender holds the first runner outside the landing area.",
        opponent: "The attacker moves across the keeper before the ball drops.",
        resolutions: [
          { decision: "The keeper steps through the gap and gathers above the first runner.", consequence: "The ball stays in the keeper's hands." },
          { decision: "The keeper starts out, stops and reaches from behind the crowd.", consequence: "The ball drops loose beyond the first runner." },
        ],
      },
      {
        id: "gk-area-outswing-handoff", phase: "restart",
        partners: ["CB"], opponents: ["ST","CB"],
        formats: ["eleven"], questions: ["trial-GK"],
        opening: "A corner swings away from the near-post group.",
        partner: "The centre-back moves to meet the flight facing the ball.",
        opponent: "The attacker holds a position between defender and keeper.",
        resolutions: [
          { decision: "The keeper checks the first step and leaves room for the defender.", consequence: "The defender has a clear run to the ball." },
          { decision: "The keeper follows the ball into the defender's starting lane.", consequence: "Keeper and defender reach the same patch with the ball still dropping." },
        ],
      },
    ],
  },
  "gk-sweeper": {
    brief: {
      briefId: "gk-sweeper", brief: "Sweeper keeper", position: "GK",
      roles: ["sweeper"], trait: "dropsDeep", skill: "pace",
      nextTest: "Compare starting distance, defender and runner at release. Against a quicker forward, does the keeper still arrive first?",
    },
    problems: [
      {
        id: "gk-sweeper-line-through-ball", phase: "recovery",
        partners: ["CB"], opponents: ["ST","LW","RW"],
        formats: ["eleven","smallSided"], questions: [],
        opening: "A ground pass rolls beyond the defensive line.",
        partner: "The centre-back turns towards their own goal.",
        opponent: "The forward accelerates towards the pass from the defender's shoulder.",
        resolutions: [
          { decision: "The keeper starts early and meets the ball before the forward's second stride in the box.", consequence: "The ball goes away from the central runner." },
          { decision: "The keeper waits for the defender to turn before leaving the line.", consequence: "The forward reaches the pass with room to choose a side." },
        ],
      },
      {
        id: "gk-sweeper-covering-defender", phase: "recovery",
        partners: ["CB","LB","RB"], opponents: ["ST","LW","RW"],
        formats: ["eleven","smallSided"], questions: [],
        opening: "A defender drops onto the path of a ball behind the line.",
        partner: "The recovering defender gets between the pass and the runner.",
        opponent: "The forward curves away to offer a square pass.",
        resolutions: [
          { decision: "The keeper slows behind the defender and protects the square option.", consequence: "There is cover between the receiver and goal." },
          { decision: "The keeper races past their covering defender.", consequence: "The square pass travels across an exposed goalmouth." },
        ],
      },
    ],
  },
  "gk-distributor": {
    brief: {
      briefId: "gk-distributor", brief: "Build-up distributor", position: "GK",
      roles: ["sweeper"], trait: "playsShortPasses", skill: "passing",
      nextTest: "Separate pass selection and execution from the receiver’s contest. Watch against a press that leaves a different outlet.",
    },
    problems: [
      {
        id: "gk-distributor-draw-first-presser", phase: "buildup",
        partners: ["CB","LB","RB"], opponents: ["ST","CAM"],
        formats: ["eleven","smallSided"], questions: [],
        opening: "The keeper has the ball with a defender available to one side.",
        partner: "The defender widens to receive outside the first forward.",
        opponent: "The forward starts centrally and then commits to the keeper.",
        resolutions: [
          { decision: "The keeper waits for the forward to commit before releasing the pass.", consequence: "A teammate receives beyond the first pressure." },
          { decision: "The keeper releases while the forward can still change direction.", consequence: "The defender receives with the forward already closing the return." },
        ],
      },
      {
        id: "gk-distributor-short-exits-closed", phase: "buildup",
        partners: ["LB","RB"], opponents: ["LW","RW","ST"],
        formats: ["eleven","smallSided"], questions: [],
        opening: "The keeper looks for a way out as the short lanes close.",
        partner: "The fullback pulls towards the line beyond the first presser.",
        opponent: "The forward stands across the short pass towards the centre.",
        resolutions: [
          { decision: "The keeper clips the ball towards the fullback's outside shoulder.", consequence: "The fullback can reach it facing upfield." },
          { decision: "The keeper sends it towards the fullback's inside shoulder.", consequence: "The ball drops between the receiver and pressure." },
        ],
      },
    ],
  },
  "cb-stopper": {
    brief: {
      briefId: "cb-stopper", brief: "Front-foot stopper", position: "CB",
      roles: ["noNonsenseCB"], trait: "marksPlayerTightly", skill: "anticipation",
      nextTest: "File when they stepped and who covered. Revisit against a striker who lays the ball off first time.",
    },
    problems: [
      {
        id: "cb-stopper-striker-shows-short", phase: "press",
        partners: ["CB","CDM"], opponents: ["ST"],
        formats: ["eleven","smallSided"], questions: ["defensiveIntervention"],
        opening: "A striker comes short to receive with their back to goal.",
        partner: "The covering teammate drops behind the pressing defender.",
        opponent: "The striker checks towards the pass with one shoulder open.",
        resolutions: [
          { decision: "The defender steps as the pass travels and closes the open shoulder.", consequence: "The striker has to play backwards." },
          { decision: "The defender steps only once the striker has controlled the pass.", consequence: "The striker turns to face goal." },
        ],
      },
      {
        id: "cb-stopper-two-striker-exchange", phase: "recovery",
        partners: ["CB"], opponents: ["ST"],
        formats: ["eleven"], system: "opposingPair", questions: ["trial-CB","defensiveIntervention"],
        opening: "One of two forwards drops away from the back line.",
        partner: "The covering centre-back stays central rather than following short.",
        opponent: "The second forward begins a run into the space behind the dropping striker.",
        resolutions: [
          { decision: "The defender holds the line and passes on the short receiver.", consequence: "The second run meets a defender goalside." },
          { decision: "The defender follows the short player into midfield.", consequence: "The second forward reaches the unguarded channel." },
        ],
      },
    ],
  },
  "cb-cover": {
    brief: {
      briefId: "cb-cover", brief: "Cover defender", position: "CB",
      roles: ["libero","noNonsenseCB"], trait: "staysBack", skill: "positioning",
      nextTest: "The delay can protect the goal without a tackle. Watch whether the same choice works against a forward facing play.",
    },
    problems: [
      {
        id: "cb-cover-partner-steps", phase: "recovery",
        partners: ["CB"], opponents: ["ST","LW","RW"],
        formats: ["eleven","smallSided"], questions: ["trial-CB","defensiveIntervention"],
        opening: "A defender steps out of the line as a runner crosses behind.",
        partner: "The other centre-back goes towards the receiver's feet.",
        opponent: "The forward changes direction into the space behind that defender.",
        resolutions: [
          { decision: "The covering defender drops diagonally across the runner's path.", consequence: "The through lane closes before the passer releases." },
          { decision: "The covering defender moves up alongside the stepping partner.", consequence: "The runner reaches the passing lane unopposed." },
        ],
      },
      {
        id: "cb-cover-corner-counter", phase: "transition",
        partners: ["CM","CDM"], opponents: ["LW","RW","ST"],
        formats: ["eleven"], questions: ["defensiveIntervention"],
        opening: "An attacking corner is cleared into space outside the box.",
        partner: "A midfielder chases back towards the centre.",
        opponent: "The counterattacker carries diagonally to draw the last defender away.",
        resolutions: [
          { decision: "The defender delays outside the carrier's strong route to goal.", consequence: "Midfield cover arrives before the central pass opens." },
          { decision: "The defender commits to the first change of direction.", consequence: "The central pass opens before the recovering player arrives." },
        ],
      },
    ],
  },
  "cb-passer": {
    brief: {
      briefId: "cb-passer", brief: "Ball-playing centre-back", position: "CB",
      roles: ["ballPlayingDefender","libero"], trait: "runsWithBall", skill: "passing",
      nextTest: "Preserve where the pass landed and who had space. Recheck distribution when a presser closes from the opposite shoulder.",
    },
    problems: [
      {
        id: "cb-passer-split-first-line", phase: "buildup",
        partners: ["CM","CDM","CAM"], opponents: ["ST","CAM"],
        formats: ["eleven","smallSided"], questions: [],
        opening: "A forward closes the central outlet as the defender receives.",
        partner: "A midfielder holds a position beyond the first presser.",
        opponent: "The forward angles the run to take away the direct pass.",
        resolutions: [
          { decision: "The defender carries across the forward's shoulder before releasing.", consequence: "The midfielder receives facing play beyond the first line." },
          { decision: "The defender releases while the forward still covers the angle.", consequence: "The midfielder has to retreat to keep the ball." },
        ],
      },
      {
        id: "cb-passer-diagonal-beyond-press", phase: "progression",
        partners: ["LW","RW","LB","RB"], opponents: ["LB","RB"],
        formats: ["eleven"], questions: [],
        opening: "The opposition squeezes towards the side of the ball.",
        partner: "The wide teammate stays beyond the far defender.",
        opponent: "The far defender steps inward with the rest of the line.",
        resolutions: [
          { decision: "The centre-back strikes the diagonal before the far defender turns.", consequence: "The ball drops into space ahead of the wide player." },
          { decision: "The centre-back waits for an extra settling touch.", consequence: "The far defender is back under the descending pass." },
        ],
      },
    ],
  },
  "cb-outside-three": {
    brief: {
      briefId: "cb-outside-three", brief: "Outside centre-back in a three", position: "CB",
      roles: ["ballPlayingDefender","noNonsenseCB"], trait: "driftsWide", skill: "defensiveAwareness",
      nextTest: "Record the handoff and central cover. Watch whether they can defend that channel when the nearest midfielder is late.",
    },
    problems: [
      {
        id: "cb-outside-three-wingback-stranded", phase: "transition",
        partners: ["LB","RB"], opponents: ["LW","RW"],
        formats: ["eleven"], system: "backThree", questions: ["defensiveIntervention"],
        opening: "A wide turnover leaves the wingback upfield.",
        partner: "The wingback starts a recovery run outside the ball.",
        opponent: "The opposing winger drives at the exposed channel.",
        resolutions: [
          { decision: "The outside centre-back slows the carrier without leaving the inside lane.", consequence: "The wingback recovers alongside the ball." },
          { decision: "The centre-back rushes out in a straight line towards the carrier.", consequence: "The inside route opens before help arrives." },
        ],
      },
      {
        id: "cb-outside-three-wide-handoff", phase: "box",
        partners: ["LB","RB"], opponents: ["ST","LW","RW"],
        formats: ["eleven"], system: "backThree", questions: ["defensiveIntervention"],
        opening: "A forward peels away from the box towards the wingback.",
        partner: "The wingback turns to take the runner outside.",
        opponent: "The forward keeps moving towards the touchline.",
        resolutions: [
          { decision: "The centre-back checks the handoff and keeps the middle covered.", consequence: "A defender remains between the next delivery and goal." },
          { decision: "The centre-back continues tracking after the wingback takes over.", consequence: "The delivery reaches the space both defenders left." },
        ],
      },
    ],
  },
  "lb-overlap": {
    brief: {
      briefId: "lb-overlap", brief: "Overlapping fullback", position: "LB",
      roles: ["wingBack","fullBack"], trait: "driftsWide", skill: "offTheBall",
      nextTest: "Record the winger’s lane at the start. Watch whether the fullback can delay the run when width is already occupied.",
    },
    problems: [
      {
        id: "lb-overlap-winger-inside", phase: "progression",
        partners: ["LW","CAM"], opponents: ["RB","RW"],
        formats: ["eleven","smallSided"], questions: ["chanceCreation"],
        opening: "The winger moves inside and takes a marker along.",
        partner: "The supporting winger draws the ball towards the half-space.",
        opponent: "The opposing marker narrows towards the winger's first touch.",
        resolutions: [
          { decision: "The fullback runs outside as the marker turns in.", consequence: "There is an outside receiver beyond the defender." },
          { decision: "The fullback starts before the winger can turn the marker.", consequence: "The defender stays level with the outside run." },
        ],
      },
      {
        id: "lb-overlap-occupied-width", phase: "progression",
        partners: ["LW"], opponents: ["RB","RW"],
        formats: ["eleven","smallSided"], questions: [],
        opening: "The winger stays on the touchline as the fullback approaches.",
        partner: "The winger receives with little space outside.",
        opponent: "The marker faces the winger with the touchline alongside.",
        resolutions: [
          { decision: "The fullback checks the overlap and offers a pass behind the ball.", consequence: "The winger can recycle without losing the outside lane." },
          { decision: "The fullback overlaps into the winger's lane.", consequence: "Two teammates and the marker crowd the same strip." },
        ],
      },
    ],
  },
  "lb-inverted": {
    brief: {
      briefId: "lb-inverted", brief: "Inverted fullback", position: "LB",
      roles: ["invertedFullBack"], trait: "playsShortPasses", skill: "positioning",
      nextTest: "Track the inside reception and who secured the flank. Revisit with a covering midfielder versus an exposed one.",
    },
    problems: [
      {
        id: "lb-inverted-inside-reception", phase: "buildup",
        partners: ["CDM","CM"], opponents: ["CAM","ST"],
        formats: ["eleven","smallSided"], questions: ["receivingPressure"],
        opening: "The fullback moves inside as the first line presses.",
        partner: "The holder shifts away to create a second angle.",
        opponent: "The first presser curves across the direct pass into midfield.",
        resolutions: [
          { decision: "The fullback receives beyond the presser on the far foot.", consequence: "The ball reaches midfield with an option ahead." },
          { decision: "The fullback checks to the ball on the same side as the holder.", consequence: "Both options remain in the presser's shadow." },
        ],
      },
      {
        id: "lb-inverted-vacated-flank", phase: "transition",
        partners: ["CDM","CM"], opponents: ["RW","RB"],
        formats: ["eleven","smallSided"], questions: ["defensiveIntervention"],
        opening: "Possession changes with the fullback still inside.",
        partner: "The holding player is recovering towards the central lane.",
        opponent: "The opposing wide player stays outside and waits for a switch.",
        resolutions: [
          { decision: "The fullback turns outwards as the pass travels backwards.", consequence: "The wide receiver faces a defender when the switch arrives." },
          { decision: "The fullback continues following the ball inside.", consequence: "The switch finds the receiver with the flank open." },
        ],
      },
    ],
  },
  "lb-back-post": {
    brief: {
      briefId: "lb-back-post", brief: "Back-post defender", position: "LB",
      roles: ["fullBack"], trait: "marksPlayerTightly", skill: "marking",
      nextTest: "Watch the runner before the delivery. A clearance at full stretch could reflect recovery after losing the starting position.",
    },
    problems: [
      {
        id: "lb-back-post-runner-at-cross", phase: "box",
        partners: ["CB"], opponents: ["RW","ST"],
        formats: ["eleven","smallSided"], questions: ["trial-LB","trial-RB","defensiveIntervention"],
        opening: "A cross travels from the other flank towards a runner.",
        partner: "The centre-back guards the space at the near post.",
        opponent: "The far runner moves from outside the fullback towards goal.",
        resolutions: [
          { decision: "The fullback gets inside the runner before looking back at the cross.", consequence: "The runner cannot reach the delivery cleanly." },
          { decision: "The fullback tracks the ball as the runner cuts inside.", consequence: "The runner reaches the dropping ball goalside." },
        ],
      },
      {
        id: "lb-back-post-second-arrival", phase: "box",
        partners: ["CB","CDM"], opponents: ["RW","CAM"],
        formats: ["eleven","smallSided"], questions: ["trial-LB","trial-RB","defensiveIntervention"],
        opening: "A switch draws the back line towards a first runner.",
        partner: "The covering teammate takes the first runner across the box.",
        opponent: "A second runner arrives behind the fullback's outside shoulder.",
        resolutions: [
          { decision: "The fullback scans behind while the first delivery is checked.", consequence: "The second runner stays in view as the cross comes." },
          { decision: "The fullback follows the first run towards the ball.", consequence: "The second runner reaches the far post untracked." },
        ],
      },
    ],
  },
  "lb-back-three": {
    brief: {
      briefId: "lb-back-three", brief: "Fullback forming a back three", position: "LB",
      roles: ["fullBack","invertedFullBack"], trait: "staysBack", skill: "defensiveAwareness",
      nextTest: "The value may be a spare defender or a spare passer. Watch how their choice changes against two forwards.",
    },
    problems: [
      {
        id: "lb-back-three-opposite-back-advances", phase: "transition",
        partners: ["RB"], opponents: ["ST","RW"],
        formats: ["eleven"], questions: ["defensiveIntervention"],
        opening: "The opposite fullback is high when the attack breaks down.",
        partner: "The far fullback has to recover from ahead of the ball.",
        opponent: "A forward offers for the first central counter pass.",
        resolutions: [
          { decision: "The left-back stays alongside the centre-backs and closes the pass.", consequence: "The first outlet goes wide." },
          { decision: "The left-back steps towards the clearance as the forward checks short.", consequence: "The counter goes straight through the middle." },
        ],
      },
      {
        id: "lb-back-three-spare-defender", phase: "buildup",
        partners: ["LW","CM"], opponents: ["ST"],
        formats: ["eleven"], questions: [],
        opening: "A single forward faces a back line with a spare player.",
        partner: "The teammate ahead waits beyond the forward's shoulder.",
        opponent: "The striker shifts towards the first centre-back.",
        resolutions: [
          { decision: "The fullback carries into the spare space before passing ahead.", consequence: "A midfielder has to leave the receiver to meet the ball." },
          { decision: "The fullback stays in line and passes square at once.", consequence: "The striker screens the same receiver again." },
        ],
      },
    ],
  },
  "rb-underlap": {
    brief: {
      briefId: "rb-underlap", brief: "Underlapping fullback", position: "RB",
      roles: ["invertedFullBack","wingBack"], trait: "movesIntoChannels", skill: "offTheBall",
      nextTest: "Mark the teammate’s position before crediting the run or the restraint. Test it when the winger cuts inside early.",
    },
    problems: [
      {
        id: "rb-underlap-inside-run", phase: "progression",
        partners: ["RW"], opponents: ["LB","LW"],
        formats: ["eleven","smallSided"], questions: ["chanceCreation"],
        opening: "The winger holds the width and pins the outside defender.",
        partner: "The winger receives near the line, still facing infield.",
        opponent: "The marker edges outside to block the run down the line.",
        resolutions: [
          { decision: "The fullback runs inside the marker as the winger looks up.", consequence: "There is a reverse pass beyond the defender." },
          { decision: "The fullback waits until the winger is forced towards the line.", consequence: "The marker has time to close the inside pass." },
        ],
      },
      {
        id: "rb-underlap-occupied-inside", phase: "progression",
        partners: ["CAM","CM"], opponents: ["LB","LW"],
        formats: ["eleven","smallSided"], questions: [],
        opening: "The inside channel is already occupied when the fullback arrives.",
        partner: "An attacking midfielder checks into that channel.",
        opponent: "The wide defender holds ground between the ball and the byline.",
        resolutions: [
          { decision: "The fullback stays behind the ball for a return pass.", consequence: "The blocked attack can start again from a different angle." },
          { decision: "The fullback runs into the occupied channel.", consequence: "Two receiving options disappear behind the same defender." },
        ],
      },
    ],
  },
  "rb-wingback": {
    brief: {
      briefId: "rb-wingback", brief: "Wingback providing width", position: "RB",
      roles: ["wingBack"], trait: "driftsWide", skill: "stamina",
      nextTest: "Separate distance covered from timing. Watch who protects the channel when the wingback moves up to contest the pass.",
    },
    problems: [
      {
        id: "rb-wingback-far-switch", phase: "progression",
        partners: ["CB","CM"], opponents: ["LB","LW"],
        formats: ["eleven"], system: "backThree", questions: [],
        opening: "Play is crowded on the opposite side of a three-back shape.",
        partner: "The teammate on the ball turns out of pressure towards the far side.",
        opponent: "The far defender has narrowed with the ball.",
        resolutions: [
          { decision: "The wingback waits on the line and receives the switch beyond pressure.", consequence: "The receiver has room to face forward." },
          { decision: "The wingback comes infield before the switch is struck.", consequence: "The ball lands within reach of the recovering marker." },
        ],
      },
      {
        id: "rb-wingback-outlet-bounces", phase: "recovery",
        partners: ["CB"], opponents: ["LW","ST"],
        formats: ["eleven"], system: "backThree", questions: ["defensiveIntervention"],
        opening: "A bouncing outlet tempts the wingback out of the back line.",
        partner: "The outside centre-back is occupied towards the middle.",
        opponent: "The wide forward starts behind the wingback as the ball bounces.",
        resolutions: [
          { decision: "The wingback delays until cover moves across.", consequence: "The forward meets a defender in the channel." },
          { decision: "The wingback leaves the line on the first bounce.", consequence: "The forward runs into an empty channel." },
        ],
      },
    ],
  },
  "rb-presser": {
    brief: {
      briefId: "rb-presser", brief: "Pressing fullback", position: "RB",
      roles: ["fullBack","wingBack"], trait: "divesStraightIn", skill: "pressing",
      nextTest: "Record the receiver’s available exits and the nearest cover. Try the same pressing cue against a quicker combination.",
    },
    problems: [
      {
        id: "rb-presser-slow-wide-pass", phase: "press",
        partners: ["CM","CB"], opponents: ["LW","LB"],
        formats: ["eleven","smallSided"], questions: ["defensiveIntervention"],
        opening: "A slow pass rolls towards the touchline.",
        partner: "A teammate cuts off the inward return pass.",
        opponent: "The receiver approaches the ball facing their own goal.",
        resolutions: [
          { decision: "The fullback arrives as the receiver turns towards the line.", consequence: "The next pass goes backwards along the line." },
          { decision: "The fullback waits for the receiver to turn before closing.", consequence: "The receiver faces infield with time." },
        ],
      },
      {
        id: "rb-presser-third-player", phase: "press",
        partners: ["CB","CDM"], opponents: ["LW","CAM"],
        formats: ["eleven","smallSided"], questions: ["defensiveIntervention"],
        opening: "The receiver shapes for a first-time return on the touchline.",
        partner: "A covering teammate holds the narrow lane behind the fullback.",
        opponent: "The receiver turns a shoulder towards a runner inside.",
        resolutions: [
          { decision: "The fullback shortens the last step and follows the return lane.", consequence: "The inside runner receives under pressure." },
          { decision: "The fullback carries on past the bouncing pass.", consequence: "The third player escapes behind the challenge." },
        ],
      },
    ],
  },
  "rb-dueller": {
    brief: {
      briefId: "rb-dueller", brief: "One-on-one defender", position: "RB",
      roles: ["fullBack"], trait: "marksPlayerTightly", skill: "tackling",
      nextTest: "Patience can buy time or concede a delivery. Compare the opponent’s crossing range and where help starts.",
    },
    problems: [
      {
        id: "rb-dueller-delay-carrier", phase: "recovery",
        partners: ["CB","CDM"], opponents: ["LW","CAM"],
        formats: ["eleven","smallSided"], questions: ["defensiveIntervention"],
        opening: "A turnover leaves the fullback alone against a wide carrier.",
        partner: "A teammate recovers towards the near-post run.",
        opponent: "The winger slows and squares up the defender.",
        resolutions: [
          { decision: "The fullback keeps the carrier outside while giving ground.", consequence: "Central cover returns before the carrier turns in." },
          { decision: "The fullback reaches for the first touch with weight on the front foot.", consequence: "The carrier turns inside the recovering cover." },
        ],
      },
      {
        id: "rb-dueller-early-delivery", phase: "box",
        partners: ["CB"], opponents: ["LW","LB"],
        formats: ["eleven","smallSided"], questions: ["defensiveIntervention"],
        opening: "A switch finds the opposing winger in early crossing range.",
        partner: "The centre-back is still moving across the box.",
        opponent: "The winger opens the body on the first touch.",
        resolutions: [
          { decision: "The fullback closes the crossing foot while keeping an inside angle.", consequence: "The winger has to shift the ball before delivering." },
          { decision: "The fullback stays off to guard the dribble.", consequence: "The ball travels towards the box before cover is set." },
        ],
      },
    ],
  },
  "rb-back-post": {
    brief: {
      briefId: "rb-back-post", brief: "Right-sided back-post defender", position: "RB", introducedIn: 2,
      roles: ["fullBack","wingBack"], trait: "marksPlayerTightly", skill: "marking",
      nextTest: "Watch the right back before the cross leaves the other wing. Check who takes the second runner if the delivery is delayed.",
    },
    problems: [
      {
        id: "rb-back-post-flight-over-line", phase: "box",
        partners: ["CB"], opponents: ["LW","ST"], formats: ["eleven"], questions: ["trial-RB","trial-LB","defensiveIntervention"],
        opening: "The ball is on the defence’s left wing. A high cross clears the centre-back and drops behind the right back.",
        partner: "The centre-back leaves the far post to attack the ball at its highest point.",
        opponent: "A runner curves behind the right back towards the dropping cross.",
        resolutions: [
          { decision: "The right back checks the runner over the outside shoulder, turns side-on and heads the dropping ball behind.", consequence: "The far-post runner reaches the byline without a touch." },
          { decision: "The right back watches the centre-back jump and turns after the runner has crossed the outside shoulder.", consequence: "The far-post runner meets the cross first and heads it back across goal." },
        ],
      },
      {
        id: "rb-back-post-second-runner", phase: "box",
        partners: ["GK"], opponents: ["LW","ST"], formats: ["eleven"], questions: ["trial-RB","trial-LB","defensiveIntervention"],
        opening: "At the byline on the defence’s left, the crosser checks back. The first runner cuts across the keeper and a second waits beyond the right back.",
        partner: "The keeper sets at the near post as the first runner cuts across goal.",
        opponent: "The second runner holds wide of the right back until the crosser lifts the ball.",
        resolutions: [
          { decision: "The right back leaves the first run with the keeper, checks outside and steps in front of the second runner as the cross comes over.", consequence: "The right back volleys clear before the far-post runner can set a foot." },
          { decision: "The right back follows the first runner inside and only looks outside once the cross is in the air.", consequence: "The second runner controls the delivery at the far post before the right back can recover." },
        ],
      },
    ],
  },
};
