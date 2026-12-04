import type { BriefEntry, ProblemEntry } from "./footballTypes";

export const forwards: Record<string, { brief: BriefEntry; problems: readonly ProblemEntry[] }> = {
  "lw-dribbler": {
    brief: {
      briefId: "lw-dribbler", brief: "Touchline dribbler", position: "LW",
      roles: ["winger"], trait: "triesTricks", skill: "dribbling",
      nextTest: "Watch when the cover arrives. Can the winger still create separation when the fullback delays instead of tackling?",
    },
    problems: [
      {
        id: "lw-dribbler-square-fullback", phase: "progression",
        partners: ["LB","CM"], opponents: ["RB"],
        formats: ["eleven","smallSided"], questions: ["trial-LW","trial-RW","receivingPressure"],
        opening: "A wide pass reaches the winger with a defender facing square.",
        partner: "The supporting teammate stays inside to leave the outside open.",
        opponent: "The fullback plants across the inside route.",
        resolutions: [
          { decision: "The winger takes the first touch outside and gets beyond the planted foot.", consequence: "The ball reaches the byline ahead of the defender." },
          { decision: "The winger receives back towards the planted foot.", consequence: "The defender keeps the receiver in front." },
        ],
      },
      {
        id: "lw-dribbler-second-defender", phase: "progression",
        partners: ["CM","LB"], opponents: ["RB","CDM"],
        formats: ["eleven","smallSided"], questions: ["trial-LW","trial-RW","firstTouch"],
        opening: "A second defender closes the winger's route down the line.",
        partner: "The supporting player offers a short return inside.",
        opponent: "The near defender angles the approach to steer the winger outside.",
        resolutions: [
          { decision: "The winger sets inside first time and goes behind for the return.", consequence: "The team plays beyond the double pressure." },
          { decision: "The winger takes the first touch down the line into cover.", consequence: "The two opponents close the outside exit." },
        ],
      },
    ],
  },
  "lw-inside": {
    brief: {
      briefId: "lw-inside", brief: "Inside scorer", position: "LW",
      roles: ["insideForward","invertedWinger"], trait: "cutsInside", skill: "offTheBall",
      nextTest: "Follow the striker to see who created the gap. Test the winger’s choice when the shot and overlap are both available.",
    },
    problems: [
      {
        id: "lw-inside-striker-checks", phase: "progression",
        partners: ["ST"], opponents: ["CB","RB"],
        formats: ["eleven","smallSided"], questions: ["chanceCreation"],
        opening: "The striker checks short with the winger still outside.",
        partner: "The striker moves towards the ball before the wide runner starts.",
        opponent: "The nearest defender steps towards that short receiver.",
        resolutions: [
          { decision: "The winger runs inside behind the defender at the moment they step.", consequence: "The diagonal pass finds space ahead of the winger." },
          { decision: "The winger checks short alongside the striker.", consequence: "Both attackers ask for the ball in front of the line." },
        ],
      },
      {
        id: "lw-inside-overlap-or-inside", phase: "box",
        partners: ["LB"], opponents: ["CB","RB"],
        formats: ["eleven"], questions: ["chanceCreation"],
        opening: "The winger receives inside against a compact line.",
        partner: "The fullback overlaps outside with the touchline free.",
        opponent: "The outside defender stands between the winger and the centre of goal.",
        resolutions: [
          { decision: "The winger releases the overlap before the defender can turn.", consequence: "The ball travels beyond the line outside." },
          { decision: "The winger cuts across the defender's front foot.", consequence: "The defender holds the inside and the overlap goes unused." },
        ],
      },
    ],
  },
  "lw-tracker": {
    brief: {
      briefId: "lw-tracker", brief: "Two-way wide midfielder", position: "LW",
      roles: ["winger","fullBack"], trait: "marksPlayerTightly", skill: "workRate",
      nextTest: "Track the opposing fullback from before the turnover. Can the winger recover the runner when chasing the game too?",
    },
    problems: [
      {
        id: "lw-tracker-tracking-overlap", phase: "recovery",
        partners: ["LB"], opponents: ["RB"],
        formats: ["eleven","smallSided"], questions: ["defensiveIntervention"],
        opening: "The opposing fullback starts beyond the ball down the line.",
        partner: "The defending fullback stays with the carrier facing infield.",
        opponent: "The runner accelerates beyond the winger before the pass.",
        resolutions: [
          { decision: "The winger stays inside the runner and follows to the byline.", consequence: "The cutback lane remains covered." },
          { decision: "The winger doubles up on the ball carrier.", consequence: "The overlapping fullback runs clear behind both defenders." },
        ],
      },
      {
        id: "lw-tracker-switch-after-loss", phase: "transition",
        partners: ["LB","CM"], opponents: ["RB","RW"],
        formats: ["eleven","smallSided"], questions: ["defensiveIntervention"],
        opening: "The ball is lost with the opposing wide runner on the far side.",
        partner: "The teammate closest to the ball moves to delay it.",
        opponent: "The runner stays wide as the ball turns back towards the middle.",
        resolutions: [
          { decision: "The winger checks the opposite shoulder and recovers to the runner.", consequence: "The wide pass reaches a marked receiver." },
          { decision: "The winger sprints towards the ball already being delayed.", consequence: "The switch finds the far receiver alone." },
        ],
      },
    ],
  },
  "lw-creator": {
    brief: {
      briefId: "lw-creator", brief: "Wide playmaker", position: "LW",
      roles: ["advancedPlaymaker","invertedWinger"], trait: "triesKillerBalls", skill: "passing",
      nextTest: "Follow the fullback and note who provides width. Test the winger beside a fullback who stays deep.",
    },
    problems: [
      {
        id: "lw-creator-reverse-pass", phase: "progression",
        partners: ["LB"], opponents: ["RB"],
        formats: ["eleven","smallSided"], questions: ["chanceCreation"],
        opening: "The winger receives inside with a fullback providing the width.",
        partner: "The fullback starts outside the winger and runs beyond the ball.",
        opponent: "The marker turns inwards as the winger opens up centrally.",
        resolutions: [
          { decision: "The winger reverses the pass into the run before the marker turns back.", consequence: "The fullback receives beyond the pressure." },
          { decision: "The winger waits until the fullback is level with the cover.", consequence: "The wide pass arrives with the defender already across." },
        ],
      },
      {
        id: "lw-creator-deep-help", phase: "buildup",
        partners: ["CM","LB"], opponents: ["RB","CM"],
        formats: ["eleven","smallSided"], questions: ["receivingPressure"],
        opening: "The first line of pressure has blocked the normal midfield exit.",
        partner: "The inside teammate turns back towards the defence for help.",
        opponent: "The near opponent follows the winger towards midfield.",
        resolutions: [
          { decision: "The winger checks short, sets the pass and goes beyond again.", consequence: "There is a high option when the team escapes." },
          { decision: "The winger stays alongside midfield after the short exchange.", consequence: "The team comes out with no wide option ahead." },
        ],
      },
    ],
  },
  "rw-depth": {
    brief: {
      briefId: "rw-depth", brief: "Runner behind the line", position: "RW",
      roles: ["insideForward","winger"], trait: "movesIntoChannels", skill: "pace",
      nextTest: "Mark the passer’s options as well as the run. Look for a shorter starting movement against a compact block.",
    },
    problems: [
      {
        id: "rw-depth-line-steps", phase: "progression",
        partners: ["CM","CAM"], opponents: ["LB","CB"],
        formats: ["eleven","smallSided"], questions: [],
        opening: "A fullback steps towards midfield as the passer looks forward.",
        partner: "The passer turns to face the channel before releasing.",
        opponent: "The covering defender is moving towards the near touchline.",
        resolutions: [
          { decision: "The winger waits level and goes beyond as the passer opens up.", consequence: "The pass drops in stride beyond the defensive line." },
          { decision: "The winger checks back as the fullback steps up.", consequence: "The forward pass lands beyond the receiver." },
        ],
      },
      {
        id: "rw-depth-deep-line", phase: "progression",
        partners: ["CM","RB"], opponents: ["LB","CB"],
        formats: ["eleven","smallSided"], questions: [],
        opening: "The defenders hold a deep line as the winger prepares another run.",
        partner: "The teammate on the ball can play to feet but has little space behind the line.",
        opponent: "The fullback starts several steps goalside of the winger.",
        resolutions: [
          { decision: "The winger shows short and opens a return down the side.", consequence: "The passer has an outlet in front of the block." },
          { decision: "The winger runs early into the narrow space behind the line.", consequence: "The passer turns back without an available wide receiver." },
        ],
      },
    ],
  },
  "rw-outlet": {
    brief: {
      briefId: "rw-outlet", brief: "Wide target for an outlet", position: "RW",
      roles: ["winger","targetMan"], trait: "holdsUpBall", skill: "strength",
      nextTest: "Follow the striker for the intended link. Test the winger against an opponent who can match the aerial challenge.",
    },
    problems: [
      {
        id: "rw-outlet-long-to-feet", phase: "transition",
        partners: ["CM","ST"], opponents: ["LB"],
        formats: ["eleven","smallSided"], questions: ["trial-RW","trial-LW","receivingPressure"],
        opening: "A direct outlet drops towards the winger under pressure.",
        partner: "A teammate approaches from inside to collect a layoff.",
        opponent: "The fullback gets tight behind the receiver as the ball drops.",
        resolutions: [
          { decision: "The winger stands across the defender and sets the ball inside.", consequence: "A teammate can run onto the layoff." },
          { decision: "The winger tries to turn before securing the dropping ball.", consequence: "The fullback knocks the receiver away from the layoff." },
        ],
      },
      {
        id: "rw-outlet-forward-checks", phase: "progression",
        partners: ["ST"], opponents: ["LB","CB"],
        formats: ["eleven","smallSided"], questions: ["firstTouch"],
        opening: "A high outlet comes wide with the striker checking short.",
        partner: "The striker turns back towards the winger for a short set.",
        opponent: "The defender stays tight behind the winger under the ball.",
        resolutions: [
          { decision: "The winger takes pace off the ball towards the checking striker.", consequence: "The striker can connect the next pass." },
          { decision: "The winger flicks the ball on beyond the checking striker.", consequence: "The ball runs into the covering defender's path." },
        ],
      },
    ],
  },
  "rw-far-post": {
    brief: {
      briefId: "rw-far-post", brief: "Far-post runner", position: "RW",
      roles: ["insideForward","winger"], trait: "arrivesLateInBox", skill: "offTheBall",
      nextTest: "Watch the crosser before judging the run. Does the winger reset when the delivery is checked?",
    },
    problems: [
      {
        id: "rw-far-post-blind-side", phase: "box",
        partners: ["LW","LB"], opponents: ["LB","CB"],
        formats: ["eleven","smallSided"], questions: ["chanceCreation"],
        opening: "The opposite wide player reaches the byline.",
        partner: "The crosser takes a final touch towards the line before looking up.",
        opponent: "The far defender turns towards the ball and loses sight of the winger.",
        resolutions: [
          { decision: "The winger waits off the far shoulder and attacks the delivery late.", consequence: "The ball reaches the far runner beyond the first defender." },
          { decision: "The winger moves inside before the crosser can deliver.", consequence: "The far defender stays between runner and ball." },
        ],
      },
      {
        id: "rw-far-post-delivery-held", phase: "box",
        partners: ["LW","LB"], opponents: ["LB","CB"],
        formats: ["eleven","smallSided"], questions: [],
        opening: "The opposite winger checks the delivery after shaping to cross.",
        partner: "The crosser cuts back onto the other foot.",
        opponent: "The far defender drops towards goal on the first crossing movement.",
        resolutions: [
          { decision: "The winger checks the first run and resets behind the defender.", consequence: "The far side still has a receiver for the delayed ball." },
          { decision: "The winger keeps drifting into the crowd after the delivery is held.", consequence: "The cleared ball drops into an empty far channel." },
        ],
      },
    ],
  },
  "rw-presser": {
    brief: {
      briefId: "rw-presser", brief: "Winger setting the press", position: "RW",
      roles: ["winger","pressingForward"], trait: "marksPlayerTightly", skill: "pressing",
      nextTest: "Follow the opponent’s outlet off the ball. Look for an adjusted pressing angle after the buildup changes.",
    },
    problems: [
      {
        id: "rw-presser-wingback-outlet", phase: "press",
        partners: ["ST","CAM"], opponents: ["CB"],
        formats: ["eleven"], system: "opposingThree", questions: ["defensiveIntervention"],
        opening: "An outside centre-back takes the ball with a wingback available.",
        partner: "The central presser stands across the pass to the other centre-back.",
        opponent: "The outside centre-back turns towards the wide exit.",
        resolutions: [
          { decision: "The winger curves the press across the pass to the wingback.", consequence: "The next pass goes towards the crowded centre." },
          { decision: "The winger charges straight towards the ball.", consequence: "The pass outside beats the first pressure." },
        ],
      },
      {
        id: "rw-presser-inverted-outlet", phase: "press",
        partners: ["CM","ST"], opponents: ["LB"],
        formats: ["eleven","smallSided"], questions: ["defensiveIntervention"],
        opening: "The opposition fullback moves inside during buildup.",
        partner: "The nearest teammate approaches the centre-back from the middle.",
        opponent: "The fullback checks towards an inside pass rather than staying on the line.",
        resolutions: [
          { decision: "The winger changes angle to cover the inside receiver.", consequence: "The ball stays with the back line." },
          { decision: "The winger makes the same run towards the touchline.", consequence: "The fullback receives inside the first press." },
        ],
      },
    ],
  },
  "st-target": {
    brief: {
      briefId: "st-target", brief: "Target forward", position: "ST",
      roles: ["targetMan"], trait: "playsWithBackToGoal", skill: "strength",
      nextTest: "Watch the distance to support before rating the layoff. Test whether the striker can protect the ball until help arrives.",
    },
    problems: [
      {
        id: "st-target-direct-clearance", phase: "transition",
        partners: ["CM","CAM"], opponents: ["CB"],
        formats: ["eleven","smallSided"], questions: ["receivingPressure","firstTouch"],
        opening: "A long clearance drops towards the striker with support coming up.",
        partner: "A midfielder runs towards the landing point facing forward.",
        opponent: "The centre-back approaches from behind the striker.",
        resolutions: [
          { decision: "The striker pins the defender and cushions the ball across to support.", consequence: "The midfielder reaches the set facing upfield." },
          { decision: "The striker takes the first touch back into the defender.", consequence: "The midfielder has to turn back to recover the loose ball." },
        ],
      },
      {
        id: "st-target-late-support", phase: "progression",
        partners: ["CM","CAM"], opponents: ["CB"],
        formats: ["eleven","smallSided"], questions: ["firstTouch"],
        opening: "A clearance reaches the striker while the nearest support is still deep.",
        partner: "The midfield runner has several strides left to reach the contest.",
        opponent: "The defender holds the space behind the striker in case of a flick.",
        resolutions: [
          { decision: "The striker protects the ball until the runner gets within passing distance.", consequence: "The next pass reaches a teammate." },
          { decision: "The striker flicks the clearance on before help is close.", consequence: "The defender collects without another attacker nearby." },
        ],
      },
    ],
  },
  "st-channel": {
    brief: {
      briefId: "st-channel", brief: "Channel runner", position: "ST",
      roles: ["advancedForward","pressingForward"], trait: "movesIntoChannels", skill: "offTheBall",
      nextTest: "Follow the centre-back during the second run. Does the movement still create an opening against cover that holds its position?",
    },
    problems: [
      {
        id: "st-channel-bent-run", phase: "progression",
        partners: ["CM","CAM"], opponents: ["CB"],
        formats: ["eleven","smallSided"], questions: ["trial-ST"],
        opening: "A diagonal pass is available behind a stepping back line.",
        partner: "The passer looks up just as the striker approaches the outside shoulder.",
        opponent: "The centre-back moves forward while watching the ball.",
        resolutions: [
          { decision: "The striker bends the run across the shoulder as the pass is released.", consequence: "The receiver meets the ball beyond the line." },
          { decision: "The striker runs straight towards the pass in front of the defender.", consequence: "The defender stays alongside the receiver." },
        ],
      },
      {
        id: "st-channel-drags-cover", phase: "progression",
        partners: ["LW","RW","CAM"], opponents: ["CB"],
        formats: ["eleven","smallSided"], questions: ["trial-ST","chanceCreation"],
        opening: "A fullback drops to cover the striker's run towards the channel.",
        partner: "A teammate runs inside as the striker moves away from goal.",
        opponent: "The centre-back turns to follow the striker outwards.",
        resolutions: [
          { decision: "The striker keeps moving wide until the central teammate goes through.", consequence: "A central runner reaches the space the striker vacated." },
          { decision: "The striker turns back into the middle before the teammate can enter.", consequence: "The defenders stay close enough to cover the central run." },
        ],
      },
    ],
  },
  "st-false-nine": {
    brief: {
      briefId: "st-false-nine", brief: "False nine", position: "ST",
      roles: ["advancedPlaymaker","trequartista"], trait: "dropsDeep", skill: "teamwork",
      nextTest: "Observe the wingers as well as the striker. Try a match with a runner going beyond before attributing the failure.",
    },
    problems: [
      {
        id: "st-false-nine-defender-follows", phase: "progression",
        partners: ["LW","RW"], opponents: ["CB"],
        formats: ["eleven","smallSided"], questions: ["chanceCreation"],
        opening: "The striker comes into midfield with a defender following.",
        partner: "The winger starts beyond the striker into the central lane.",
        opponent: "The centre-back follows the striker away from the line.",
        resolutions: [
          { decision: "The striker sets first time and leaves the path clear for the winger.", consequence: "The next pass goes through the space behind the defender." },
          { decision: "The striker turns back towards goal while the defender is tight.", consequence: "The forward lane closes before the winger can receive." },
        ],
      },
      {
        id: "st-false-nine-defender-holds", phase: "buildup",
        partners: ["LW","RW","CAM"], opponents: ["CDM","CM"],
        formats: ["eleven","smallSided"], questions: ["receivingPressure"],
        opening: "The striker drops but the back line stays in position.",
        partner: "The supporting runner is still in front of the defensive line.",
        opponent: "The holding midfielder steps across the pass into the striker.",
        resolutions: [
          { decision: "The striker checks the shoulder and moves beyond the holder before showing again.", consequence: "The passer finds a receiver outside the screen." },
          { decision: "The striker waits in the holder's shadow for the original pass.", consequence: "The pass reaches the defending midfielder first." },
        ],
      },
    ],
  },
  "st-finisher": {
    brief: {
      briefId: "st-finisher", brief: "Penalty-box finisher", position: "ST",
      roles: ["poacher"], trait: "placesShots", skill: "anticipation",
      nextTest: "Record arriving free separately from finishing. Test those movements against a defender who keeps sight of both ball and striker.",
    },
    problems: [
      {
        id: "st-finisher-near-post-separation", phase: "box",
        partners: ["LW","RW","LB","RB"], opponents: ["CB"],
        formats: ["eleven","smallSided"], questions: ["trial-ST"],
        opening: "A driven delivery is coming towards the near post.",
        partner: "The crosser takes the last touch forwards before releasing.",
        opponent: "The nearest defender looks away from the striker towards the crosser.",
        resolutions: [
          { decision: "The striker steps away first, then darts across the defender's front.", consequence: "The striker reaches the delivery first." },
          { decision: "The striker goes straight towards the near post from the same shoulder.", consequence: "The defender reaches the line of the delivery first." },
        ],
      },
      {
        id: "st-finisher-cutback-stop", phase: "box",
        partners: ["LW","RW","LB","RB"], opponents: ["CB"],
        formats: ["eleven","smallSided"], questions: ["trial-ST"],
        opening: "The ball goes wide again with the back line running towards goal.",
        partner: "The wide teammate turns back towards the penalty spot.",
        opponent: "The centre-back keeps retreating towards the goalmouth.",
        resolutions: [
          { decision: "The striker stops early behind the moving line and adjusts to the cutback.", consequence: "The ball reaches the striker clear of the first defender." },
          { decision: "The striker continues running towards the goalmouth with the line.", consequence: "The cutback travels behind the nearest attackers." },
        ],
      },
    ],
  },
};
