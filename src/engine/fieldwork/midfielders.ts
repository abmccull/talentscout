import type { BriefEntry, ProblemEntry } from "./footballTypes";

export const midfielders: Record<string, { brief: BriefEntry; problems: readonly ProblemEntry[] }> = {
  "cdm-screen": {
    brief: {
      briefId: "cdm-screen", brief: "Positional screen", position: "CDM",
      roles: ["anchorMan","halfBack"], trait: "staysBack", skill: "positioning",
      nextTest: "Watch the runner at the moment the six moves. Can they hand off the decoy when the eight is closer?",
    },
    problems: [
      {
        id: "cdm-screen-ten-drops", phase: "recovery",
        partners: ["CB","CM"], opponents: ["CAM","ST"],
        formats: ["eleven","smallSided"], questions: ["defensiveIntervention","trial-CDM"],
        opening: "The opposition regain the ball wide as a forward drops into the central lane.",
        partner: "The nearest teammate recovers towards that lane from behind the ball.",
        opponent: "The receiver moves twice across the holder's field of view.",
        resolutions: [
          { decision: "The holder stays goalside between receiver and ball.", consequence: "The wide player has to pass back." },
          { decision: "The holder jumps towards the wide player before cover arrives.", consequence: "The central receiver gets the next pass facing goal." },
        ],
      },
      {
        id: "cdm-screen-wide-decoy", phase: "transition",
        partners: ["CM","CB"], opponents: ["CAM","ST"],
        formats: ["eleven","smallSided"], questions: ["defensiveIntervention","trial-CDM"],
        opening: "A decoy moves wide as the ball changes sides.",
        partner: "The near teammate is still ahead of the ball when the decoy moves.",
        opponent: "The decoy looks back and takes another step away from the centre.",
        resolutions: [
          { decision: "The holder lets the decoy go and tracks the next central runner.", consequence: "The central pass stays closed." },
          { decision: "The holder follows the decoy towards the touchline.", consequence: "A runner receives in the space in front of the centre-backs." },
        ],
      },
    ],
  },
  "cdm-distributor": {
    brief: {
      briefId: "cdm-distributor", brief: "Deep distributor", position: "CDM",
      roles: ["deepLyingPlaymaker"], trait: "dictatesTempo", skill: "passing",
      nextTest: "Separate timing and execution from the winger's movement. Revisit against a forward who screens the partner instead of pressing.",
    },
    problems: [
      {
        id: "cdm-distributor-pivot-escape", phase: "buildup",
        partners: ["CDM","CM"], opponents: ["ST","CAM"],
        formats: ["eleven"], system: "doublePivot", questions: ["receivingPressure"],
        opening: "Two holders offer different angles as a forward closes.",
        partner: "The partner shifts away and receives on the side facing upfield.",
        opponent: "The forward starts towards the first holder as the ball travels.",
        resolutions: [
          { decision: "The holder waits for the forward to commit before playing across.", consequence: "The partner has an outlet beyond the press." },
          { decision: "The holder passes back across before committing the forward.", consequence: "The same forward can close the second holder." },
        ],
      },
      {
        id: "cdm-distributor-diagonal-timing", phase: "progression",
        partners: ["LW","RW"], opponents: ["LB","RB"],
        formats: ["eleven","smallSided"], questions: [],
        opening: "A winger checks short as the holder looks across the pitch.",
        partner: "The winger turns back towards the passer before the ball is struck.",
        opponent: "The opposing fullback moves forward from behind the winger.",
        resolutions: [
          { decision: "The holder plays towards the checking receiver's feet.", consequence: "The winger can connect play before the marker arrives." },
          { decision: "The holder aims into space beyond the checking winger.", consequence: "The fullback gets between receiver and ball." },
        ],
      },
    ],
  },
  "cdm-winner": {
    brief: {
      briefId: "cdm-winner", brief: "Ball-winning midfielder", position: "CDM",
      roles: ["anchorMan","boxToBox"], trait: "divesStraightIn", skill: "tackling",
      nextTest: "Note the receiver's body position and who remained goalside. Watch a contest where stepping out would leave a runner free.",
    },
    problems: [
      {
        id: "cdm-winner-loose-control", phase: "press",
        partners: ["CM","CB"], opponents: ["CM","CAM"],
        formats: ["eleven","smallSided"], questions: ["defensiveIntervention"],
        opening: "The receiver takes a loose first touch in front of midfield.",
        partner: "A teammate stays behind the holder to protect the central lane.",
        opponent: "The receiver reaches back for the ball on the second step.",
        resolutions: [
          { decision: "The holder meets the loose touch before the receiver can set.", consequence: "A teammate can collect forward of the challenge." },
          { decision: "The holder goes beyond the ball in the first challenge.", consequence: "The receiver turns into the space behind the holder." },
        ],
      },
      {
        id: "cdm-winner-first-time-set", phase: "transition",
        partners: ["CB","CM"], opponents: ["CAM","ST"],
        formats: ["eleven","smallSided"], questions: ["defensiveIntervention","trial-CDM"],
        opening: "The ball comes into a receiver who can set it first time.",
        partner: "The covering teammate has turned towards their own goal.",
        opponent: "The opponent opens up for a first-time layoff.",
        resolutions: [
          { decision: "The holder checks the press and stays across the return pass.", consequence: "The runner has to go around the holder." },
          { decision: "The holder steps past the receiver as the ball is set back.", consequence: "The next pass travels through the middle." },
        ],
      },
    ],
  },
  "cdm-third-back": {
    brief: {
      briefId: "cdm-third-back", brief: "Third defender in buildup", position: "CDM",
      roles: ["halfBack","anchorMan"], trait: "dropsDeep", skill: "decisionMaking",
      nextTest: "Did the extra player free a teammate, and did anyone replace the six in midfield? Recheck after an opponent changes its first line.",
    },
    problems: [
      {
        id: "cdm-third-back-split-centre-backs", phase: "buildup",
        partners: ["CB"], opponents: ["ST"],
        formats: ["eleven"], system: "opposingPair", questions: [],
        opening: "Two forwards split to press the centre-backs.",
        partner: "A centre-back widens as the holder drops between the defenders.",
        opponent: "One of the forwards turns to follow the dropping holder.",
        resolutions: [
          { decision: "The holder drops late enough to draw the forward away from the outside exit.", consequence: "The keeper can release the free defender." },
          { decision: "The holder drops early and stays square to the centre-backs.", consequence: "The forwards can keep both outside exits in front of them." },
        ],
      },
      {
        id: "cdm-third-back-single-forward", phase: "buildup",
        partners: ["CB"], opponents: ["ST"],
        formats: ["eleven"], questions: [],
        opening: "A lone forward screens the middle from the defensive line.",
        partner: "The centre-back is free to carry towards midfield.",
        opponent: "The striker leaves the centre-backs space while screening the central pass.",
        resolutions: [
          { decision: "The holder stays beyond the forward until the centre-back carries.", consequence: "There is a receiver between the first two lines." },
          { decision: "The holder goes back between both centre-backs at once.", consequence: "The ball stays in defence with nobody available in the next lane." },
        ],
      },
    ],
  },
  "cm-box-runner": {
    brief: {
      briefId: "cm-box-runner", brief: "Late box runner", position: "CM",
      roles: ["boxToBox","mezzala"], trait: "arrivesLateInBox", skill: "offTheBall",
      nextTest: "Record the runner ahead as well as the arrival. Watch when both eights have licence to go and someone must hold.",
    },
    problems: [
      {
        id: "cm-box-runner-second-phase-corner", phase: "restart",
        partners: ["LW","RW"], opponents: ["CB","CM"],
        formats: ["eleven"], questions: ["chanceCreation"],
        opening: "The defence steps out after a corner is cleared.",
        partner: "A wide teammate heads the clearance back towards the box.",
        opponent: "The defender steps forward while still looking at the dropping ball.",
        resolutions: [
          { decision: "The eight starts the second run from behind the retreating midfield.", consequence: "The runner reaches the dropping ball ahead of the line." },
          { decision: "The eight stays alongside the defenders after the first clearance.", consequence: "The stepping defender reaches the second ball first." },
        ],
      },
      {
        id: "cm-box-runner-runner-ahead", phase: "box",
        partners: ["LW","RW"], opponents: ["CB","CDM"],
        formats: ["eleven","smallSided"], questions: [],
        opening: "A winger is already attacking the central space as a low ball comes in.",
        partner: "The winger accelerates into the channel ahead of the eight.",
        opponent: "The defender retreats alongside that first runner.",
        resolutions: [
          { decision: "The eight waits outside for the ball that comes back out.", consequence: "The attack has an unmarked receiver at the edge." },
          { decision: "The eight continues into the first runner's lane.", consequence: "The space at the edge is empty when the ball comes out." },
        ],
      },
    ],
  },
  "cm-tempo": {
    brief: {
      briefId: "cm-tempo", brief: "Tempo setter", position: "CM",
      roles: ["deepLyingPlaymaker","advancedPlaymaker"], trait: "dictatesTempo", skill: "vision",
      nextTest: "Distinguish what the delay bought from what it cost. Watch with the far winger already beyond the defender.",
    },
    problems: [
      {
        id: "cm-tempo-block-shifts", phase: "progression",
        partners: ["LW","RW"], opponents: ["CM","CDM"],
        formats: ["eleven","smallSided"], questions: [],
        opening: "The block shifts towards the near side as the eight receives.",
        partner: "The far teammate stays wide and waits for a switch.",
        opponent: "The opposing midfielder takes a step towards the eight's inside touch.",
        resolutions: [
          { decision: "The eight draws the midfielder in before switching play.", consequence: "The far receiver gets time to look up." },
          { decision: "The eight plays straight across before drawing the block.", consequence: "The opposing midfield can travel with the pass." },
        ],
      },
      {
        id: "cm-tempo-transition-window", phase: "transition",
        partners: ["LW","RW"], opponents: ["LB","RB"],
        formats: ["eleven","smallSided"], questions: [],
        opening: "The far winger has a head start as possession turns over.",
        partner: "The winger accelerates beyond the nearest defender.",
        opponent: "The defender turns and starts a recovery run towards the winger.",
        resolutions: [
          { decision: "The eight sends the first available pass ahead of the runner.", consequence: "The winger can receive facing goal." },
          { decision: "The eight settles the ball twice before releasing.", consequence: "The winger receives facing back towards halfway." },
        ],
      },
    ],
  },
  "cm-shuttler": {
    brief: {
      briefId: "cm-shuttler", brief: "Pressing shuttler", position: "CM",
      roles: ["carrilero","boxToBox"], trait: "marksPlayerTightly", skill: "pressing",
      nextTest: "Follow the six on the next trigger. Does the eight stop when there is nobody in position to cover?",
    },
    problems: [
      {
        id: "cm-shuttler-slow-fullback-pass", phase: "press",
        partners: ["CDM","CM"], opponents: ["LB","RB"],
        formats: ["eleven","smallSided"], questions: ["defensiveIntervention"],
        opening: "The ball travels slowly from the middle to a fullback.",
        partner: "A teammate shifts behind the eight to secure the inside lane.",
        opponent: "The fullback waits for the ball facing the touchline.",
        resolutions: [
          { decision: "The eight jumps while the ball is travelling.", consequence: "The fullback's next ball goes back towards the corner." },
          { decision: "The eight presses after the fullback has settled the ball.", consequence: "The opposing fullback finds the inside pass." },
        ],
      },
      {
        id: "cm-shuttler-second-press", phase: "press",
        partners: ["CDM","CB"], opponents: ["CM","CAM"],
        formats: ["eleven","smallSided"], questions: ["defensiveIntervention"],
        opening: "The opposition circulate across the back after the first press.",
        partner: "The nearest cover is drawn towards the first receiver.",
        opponent: "An opposing midfielder waits in the lane the eight would leave.",
        resolutions: [
          { decision: "The eight stops at the edge of the lane and screens the midfielder.", consequence: "The next pass has to go around the block." },
          { decision: "The eight chases the second pass across the pitch.", consequence: "The midfielder receives in the vacated lane." },
        ],
      },
    ],
  },
  "cm-carrier": {
    brief: {
      briefId: "cm-carrier", brief: "Press-resistant carrier", position: "CM",
      roles: ["boxToBox","mezzala"], trait: "runsWithBall", skill: "dribbling",
      nextTest: "Note the free option before the carry. Recheck in a crowded midfield where releasing after the first touch would gain more ground.",
    },
    problems: [
      {
        id: "cm-carrier-draw-second-marker", phase: "progression",
        partners: ["CAM","CM","LW","RW"], opponents: ["CM","CDM"],
        formats: ["eleven","smallSided"], questions: ["trial-CM","firstTouch","receivingPressure"],
        opening: "The eight receives side-on with pressure on the near shoulder.",
        partner: "The supporting player moves beyond the second defender.",
        opponent: "The first marker comes tight to the receiver's near side.",
        resolutions: [
          { decision: "The eight takes the ball across the marker and releases as the next defender steps.", consequence: "The supporting runner receives beyond both opponents." },
          { decision: "The eight takes the first touch back towards the near shoulder.", consequence: "The outlet has to come short to keep possession." },
        ],
      },
      {
        id: "cm-carrier-crowded-carry", phase: "progression",
        partners: ["CM","CAM"], opponents: ["CM","CDM"],
        formats: ["eleven","smallSided"], questions: ["receivingPressure","trial-CM"],
        opening: "A short pass finds the eight between two narrow lines.",
        partner: "The teammate beyond the first marker shows briefly for a return.",
        opponent: "The nearest marker turns to follow the eight's first touch.",
        resolutions: [
          { decision: "The eight releases the ball as the first marker turns.", consequence: "The return pass takes the team beyond that marker." },
          { decision: "The eight takes on a second opponent after beating the first.", consequence: "The forward option closes and the ball goes back." },
        ],
      },
    ],
  },
  "cam-between-lines": {
    brief: {
      briefId: "cam-between-lines", brief: "Playmaker between the lines", position: "CAM",
      roles: ["advancedPlaymaker","enganche"], trait: "triesKillerBalls", skill: "vision",
      nextTest: "Follow the marker to see who opened the pocket. Try a team that passes marking duties between midfielders.",
    },
    problems: [
      {
        id: "cam-between-lines-pocket-reception", phase: "progression",
        partners: ["LW","RW"], opponents: ["CM","CDM"],
        formats: ["eleven","smallSided"], questions: ["trial-CAM","chanceCreation"],
        opening: "The ten finds a pocket behind the nearest opposing midfielder.",
        partner: "The wide runner stays outside the far defender until the pass is played.",
        opponent: "The midfielder turns towards the passer and leaves a shoulder free.",
        resolutions: [
          { decision: "The ten receives side-on and feeds the runner before the block turns.", consequence: "The runner receives beyond the nearest line." },
          { decision: "The ten takes the pass facing the original passer.", consequence: "The block can shift across before the runner gets the ball." },
        ],
      },
      {
        id: "cam-between-lines-tight-marker", phase: "progression",
        partners: ["CM","ST"], opponents: ["CDM","CM"],
        formats: ["eleven","smallSided"], questions: ["receivingPressure","firstTouch"],
        opening: "A holding midfielder follows the ten tight into a pocket.",
        partner: "The nearest teammate offers a return at an angle to the pressure.",
        opponent: "The marker steps behind the receiver as the first pass arrives.",
        resolutions: [
          { decision: "The ten sets the ball and spins past the marker for the return.", consequence: "A player receives beyond the holding midfielder." },
          { decision: "The ten turns straight into the marker before using the support.", consequence: "The receiver has to release backwards." },
        ],
      },
    ],
  },
  "cam-box-runner": {
    brief: {
      briefId: "cam-box-runner", brief: "Late box runner", position: "CAM",
      roles: ["shadowStriker"], trait: "arrivesLateInBox", skill: "offTheBall",
      nextTest: "Watch the holding midfielder as well. Does the ten change the arrival when a teammate already occupies that lane?",
    },
    problems: [
      {
        id: "cam-box-runner-striker-pins", phase: "box",
        partners: ["ST"], opponents: ["CB","CDM"],
        formats: ["eleven","smallSided"], questions: ["chanceCreation"],
        opening: "A striker holds the defenders as a cutback opens.",
        partner: "The striker stays across the nearest centre-back.",
        opponent: "The covering player retreats towards the six-yard area with the striker.",
        resolutions: [
          { decision: "The ten waits outside the retreating midfield and arrives behind it.", consequence: "The cutback reaches a free player." },
          { decision: "The ten starts alongside the striker before the ball is cut back.", consequence: "The defenders can face both arriving players." },
        ],
      },
      {
        id: "cam-box-runner-early-cross", phase: "box",
        partners: ["ST"], opponents: ["CB"],
        formats: ["eleven","smallSided"], questions: [],
        opening: "A wide player shapes for an early delivery.",
        partner: "The striker goes towards the near post as the ball travels wide.",
        opponent: "The centre-back follows the striker towards the near side.",
        resolutions: [
          { decision: "The ten checks the near-post run and holds for the second ball.", consequence: "The clearance drops near an unmarked attacker." },
          { decision: "The ten follows the striker's run towards the first delivery.", consequence: "Nobody reaches the clearance at the edge." },
        ],
      },
    ],
  },
  "cam-presser": {
    brief: {
      briefId: "cam-presser", brief: "Pressing ten", position: "CAM",
      roles: ["shadowStriker","advancedPlaymaker"], trait: "marksPlayerTightly", skill: "positioning",
      nextTest: "An interception count misses both decisions. Follow the unmarked midfielder next time the opponent rotates.",
    },
    problems: [
      {
        id: "cam-presser-screen-pivot", phase: "press",
        partners: ["ST"], opponents: ["CDM","CM"],
        formats: ["eleven","smallSided"], questions: ["defensiveIntervention"],
        opening: "A centre-back looks inside for the pivot.",
        partner: "The striker approaches the defender on an outside angle.",
        opponent: "The pivot takes a step across the ten to offer a central pass.",
        resolutions: [
          { decision: "The ten stays between the ball and the pivot as the defender moves.", consequence: "The ball goes back towards the keeper." },
          { decision: "The ten joins the striker to close the defender.", consequence: "The pivot receives through the space behind both forwards." },
        ],
      },
      {
        id: "cam-presser-midfield-rotation", phase: "press",
        partners: ["CM","ST"], opponents: ["CDM","CM"],
        formats: ["eleven","smallSided"], questions: ["defensiveIntervention"],
        opening: "The pivot drops alongside a centre-back during buildup.",
        partner: "The teammate behind the ten has to hold a deeper runner.",
        opponent: "The opposing holder draws away from the centre to offer short.",
        resolutions: [
          { decision: "The ten lets the holder drop and covers the next central receiver.", consequence: "The team in possession has to build outside." },
          { decision: "The ten chases the dropping holder into the back line.", consequence: "The next midfielder receives through the unguarded centre." },
        ],
      },
    ],
  },
  "cam-channel": {
    brief: {
      briefId: "cam-channel", brief: "Channel creator", position: "CAM",
      roles: ["trequartista","mezzala"], trait: "movesIntoChannels", skill: "passing",
      nextTest: "From the wing, check when the switch was available. Test whether the ten spots it with pressure arriving earlier.",
    },
    problems: [
      {
        id: "cam-channel-outside-centre-back", phase: "progression",
        partners: ["LB","RB"], opponents: ["CB"],
        formats: ["eleven"], system: "opposingThree", questions: ["trial-CAM","chanceCreation"],
        opening: "The ten drifts wide towards the outside centre-back.",
        partner: "The fullback starts a run beyond the ball on the touchline.",
        opponent: "The outside centre-back follows the ten away from the box.",
        resolutions: [
          { decision: "The ten releases the overlap just as the defender leaves the line.", consequence: "The fullback has space to deliver beyond the back line." },
          { decision: "The ten holds the ball after the outside defender commits.", consequence: "The fullback runs out of space before receiving." },
        ],
      },
      {
        id: "cam-channel-cross-pitch-carry", phase: "progression",
        partners: ["LW","RW"], opponents: ["CM","CDM"],
        formats: ["eleven","smallSided"], questions: ["trial-CAM"],
        opening: "A narrow midfield follows the ten across the pitch.",
        partner: "The far winger holds the width while other support comes short.",
        opponent: "The nearest marker tracks the carry across rather than stepping in.",
        resolutions: [
          { decision: "The ten finds the far winger before another teammate comes short.", consequence: "The wide player receives facing a retreating block." },
          { decision: "The ten carries until the short options converge.", consequence: "The far winger is still waiting when the block resets." },
        ],
      },
    ],
  },
};
