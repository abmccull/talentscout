import type { ProblemEntry } from "./footballTypes";

export const directorProblems: Readonly<Partial<Record<string, readonly ProblemEntry[]>>> = {
  "cam-between-lines": [{
    id: "cam-between-lines-third-player", phase: "progression",
    partners: ["CM"], opponents: ["CDM"], formats: ["eleven","smallSided"], questions: ["trial-CAM","chanceCreation"],
    opening: "The ten receives facing a holding midfielder. A teammate runs across behind that midfielder, several strides in front of the centre-backs.",
    partner: "The central midfielder cuts across the gap between the two lines and shows a hand for the pass.",
    opponent: "The holding midfielder steps towards the ball, leaving the runner outside the far shoulder.",
    resolutions: [
      { decision: "The ten looks past the holding midfielder before the first touch and slips the ball across the runner’s path.", consequence: "The runner collects between midfield and defence facing the back line." },
      { decision: "The ten takes two touches towards the holding midfielder before looking across to the runner.", consequence: "By the time the ten passes, the midfielder has turned and intercepts in front of the runner." },
    ],
  }],
  "cam-channel": [{
    id: "cam-channel-runner-checks-inside", phase: "transition",
    partners: ["RW"], opponents: ["CB"], formats: ["eleven","smallSided"], questions: ["trial-CAM","chanceCreation"],
    opening: "The ten carries through the inside-right channel. Ahead, the winger checks a run behind and comes inside, between the retreating midfield and the back line.",
    partner: "The winger pulls up short of the centre-back and points to the space at the feet.",
    opponent: "The centre-back keeps dropping for the ball in behind, leaving the checking winger free in front.",
    resolutions: [
      { decision: "The ten shapes for the through ball, checks the winger’s new run and passes flat to the inside foot.", consequence: "The winger receives in the gap and can turn before the midfield recovers." },
      { decision: "The ten plays into the channel beyond the centre-back as the winger checks inside.", consequence: "The centre-back reaches the ball first. The winger is still free between the lines." },
    ],
  }],
  "rw-outlet": [{
    id: "rw-outlet-first-touch-down-line", phase: "progression",
    partners: ["RB"], opponents: ["LB"], formats: ["eleven","smallSided"], questions: ["trial-RW","trial-LW","receivingPressure","firstTouch"],
    opening: "The right back passes firmly up the touchline. The opposing left back closes the right winger from the inside as the ball arrives.",
    partner: "The right back stays behind the pass as a short way back.",
    opponent: "The left back reaches across the winger to challenge the first touch.",
    resolutions: [
      { decision: "The winger lets the pass run across the body and uses the outside of the boot to take it down the line, past the reaching foot.", consequence: "The winger catches the ball beyond the left back and carries towards the byline." },
      { decision: "The winger takes the first touch inside, across the left back’s front foot.", consequence: "The left back pokes it away before the winger can get past." },
    ],
  }],
  "rw-depth": [{
    id: "rw-depth-wall-pass-under-pressure", phase: "transition",
    partners: ["ST"], opponents: ["LB"], formats: ["eleven","smallSided"], questions: ["trial-RW","trial-LW","receivingPressure"],
    opening: "The right winger receives with the left back tight against the outside shoulder. The striker checks short for a wall pass.",
    partner: "The striker comes towards the winger and opens up for a first-time return.",
    opponent: "The left back follows the winger to the ball, a step outside the passing lane to the striker.",
    resolutions: [
      { decision: "The winger cushions the ball into the striker and spins inside the left back as the return is played.", consequence: "The winger collects the return beyond the first defender and turns upfield." },
      { decision: "The winger sets the ball into the striker and takes a step back towards the pass before spinning.", consequence: "The left back gets across the winger to intercept the return." },
    ],
  }],
};
