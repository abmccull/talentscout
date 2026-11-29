import type { EvidenceClassificationId, PlayerAttribute } from "@/engine/core/types";
import type { PlayerMoment } from "./types";

export interface MomentAction {
  id: string;
  /** Interpretations supported by the action, independent of the scout's question. */
  classifications: readonly EvidenceClassificationId[];
  momentType: PlayerMoment["momentType"];
  /** Ordered contributors: even a one-attribute cue must describe this action. */
  attributes: readonly PlayerAttribute[];
  pressure: boolean;
  outfieldOnly?: boolean;
  descriptions: { high: string; medium: string; low: string };
  commentary: Record<"setup" | "high" | "medium" | "low", readonly [string, string]>;
  /** Peripheral text identifies the passage without inventing its outcome. */
  vague: string;
}

/** Choose the football action before calculating how well it was executed. */
export const MOMENT_ACTIONS: readonly MomentAction[] = [
  {
    id: "short-pass", momentType: "technicalAction", attributes: ["passing"], pressure: false,
    classifications: ["technicalExecution"],
    commentary: {
      setup: ["{playerName} had time for a short pass.", "A teammate offered {playerName} a simple outlet."],
      high: ["The weight let the receiver play on immediately.", "The ball met the receiver's forward foot."],
      medium: ["The receiver had to slow down to collect it.", "A touch back towards the ball broke the receiver's stride."],
      low: ["The pass ran away from the receiver.", "The ball went straight past the available foot."],
    },
    descriptions: {
      high: "{playerName} weighted a short pass precisely into a teammate's stride under minimal pressure.",
      medium: "{playerName} completed a short pass under minimal pressure, though the receiver had to check their stride.",
      low: "{playerName} misplaced a short pass under minimal pressure, frustrating teammates.",
    },
    vague: "A short passing exchange took place; the execution was difficult to judge.",
  },
  {
    id: "pressured-reception", momentType: "technicalAction", attributes: ["firstTouch", "passing"], pressure: true,
    classifications: ["technicalExecution","pressureResponse"],
    commentary: {
      setup: ["A marker closed as the ball reached {playerName}.", "{playerName} received a bouncing ball with a defender on the way."],
      high: ["The first touch opened a forward pass.", "One touch killed the bounce and the next found a teammate."],
      medium: ["It took two touches to settle before the release.", "The first touch stayed close enough to recover and pass."],
      low: ["The touch let the marker take possession.", "The defender arrived before the ball could be brought under control."],
    },
    descriptions: {
      high: "{playerName} controlled a bouncing pass with a defender closing, then released an accurate forward pass.",
      medium: "{playerName} needed a second touch with a defender closing, but recovered and found a teammate.",
      low: "{playerName} lost control of the first touch under a defender's pressure before the pass could be released.",
    },
    vague: "A player received the ball with an opponent closing; the touches were hard to separate.",
  },
  {
    id: "dribble-duel", momentType: "technicalAction", attributes: ["dribbling"], pressure: true, outfieldOnly: true,
    classifications: ["technicalExecution"],
    commentary: {
      setup: ["{playerName} faced a close marker with the ball at feet.", "A defender squared up to {playerName}."],
      high: ["A feint bought a clear route beyond the challenge.", "A shift of weight opened the space for the carry."],
      medium: ["The defender held position and the ball went back.", "The attempted turn ended with possession intact but no ground gained."],
      low: ["The defender read the touch and took the ball.", "The ball got caught between the marker's feet and the run ended."],
    },
    descriptions: {
      high: "{playerName} beat a close marker with a body feint and carried the ball into space.",
      medium: "{playerName} tried to beat a close marker, then turned back to retain the ball.",
      low: "{playerName} dribbled into the close marker and lost the ball trying to force a way through.",
    },
    vague: "A player took on a close marker; the outcome was obscured from this angle.",
  },
  {
    id: "cross", momentType: "technicalAction", attributes: ["crossing"], pressure: false, outfieldOnly: true,
    classifications: ["technicalExecution"],
    commentary: {
      setup: ["{playerName} had room to deliver from out wide.", "The ball reached {playerName} in space on the flank."],
      high: ["The cross dropped on the runner's forward foot.", "The delivery followed the teammate's run into the area."],
      medium: ["The cross reached the crowded middle without a clear target.", "Several players could reach the delivery, with no clear advantage for the runner."],
      low: ["The delivery sailed beyond the farthest runner.", "The cross carried past its target."],
    },
    descriptions: {
      high: "{playerName} used the space on the flank to deliver an accurate cross into a teammate's path.",
      medium: "{playerName} had time on the flank and sent a cross into a crowded area without finding a clear target.",
      low: "{playerName} had time on the flank but sent the cross well beyond its target.",
    },
    vague: "A cross came in from the flank; its accuracy was difficult to assess.",
  },
  {
    id: "finish", momentType: "technicalAction", attributes: ["finishing", "shooting"], pressure: false, outfieldOnly: true,
    classifications: ["technicalExecution"],
    commentary: {
      setup: ["{playerName} had space to set for a shot inside the box.", "The chance fell to {playerName} before a defender could close."],
      high: ["The strike went cleanly beyond the keeper.", "The finish found the space outside the keeper's reach."],
      medium: ["The keeper was able to get behind the shot.", "The strike stayed within comfortable reach of the keeper."],
      low: ["The contact was poor and the shot went astray.", "The shot came off the wrong part of the foot."],
    },
    descriptions: {
      high: "{playerName} found time in the box and struck a clean finish beyond the goalkeeper.",
      medium: "{playerName} found time in the box but directed the shot within the goalkeeper's reach.",
      low: "{playerName} shanked a shot from a promising position despite having time to set their feet.",
    },
    vague: "A shooting chance developed in the box; the strike was difficult to judge.",
  },
  {
    id: "contested-header", momentType: "technicalAction", attributes: ["heading"], pressure: true, outfieldOnly: true,
    classifications: ["technicalExecution"],
    commentary: {
      setup: ["{playerName} went for a header beside a defender.", "A defender jumped with {playerName} as the ball dropped."],
      high: ["The header picked out a teammate despite the challenge.", "The contact sent the ball towards the intended runner."],
      medium: ["There was contact but little control of the direction.", "The ball glanced away without finding a clear target."],
      low: ["The jump came late and the header went astray.", "The contact took the ball away from its intended target."],
    },
    descriptions: {
      high: "{playerName} directed a contested header accurately toward a teammate while a defender challenged.",
      medium: "{playerName} made contact with a contested header but could not direct it cleanly.",
      low: "{playerName} mistimed a contested header and sent the ball away from the intended target.",
    },
    vague: "Players contested a header; the quality of the contact was unclear.",
  },
  {
    id: "tackle", momentType: "technicalAction", attributes: ["tackling"], pressure: true, outfieldOnly: true,
    classifications: ["technicalExecution"],
    commentary: {
      setup: ["An attacker tried to dribble past {playerName}.", "{playerName} stepped towards a ball carrier at close range."],
      high: ["The challenge took the ball cleanly.", "A well-timed foot stopped the dribble."],
      medium: ["A touch disrupted the dribble but left the ball loose.", "The challenge reached the ball without settling who had possession."],
      low: ["The foot arrived late and the attacker kept going.", "The attacker carried the ball beyond the missed tackle."],
    },
    descriptions: {
      high: "{playerName} timed the tackle cleanly as the attacker tried to drive past.",
      medium: "{playerName} got a foot to the ball as the attacker drove past, leaving possession contested.",
      low: "{playerName} mistimed the tackle and allowed the attacker to drive past.",
    },
    vague: "A tackle was attempted in a close duel; the contact was hard to read.",
  },
  {
    id: "recovery-sprint", momentType: "physicalTest", attributes: ["pace"], pressure: true,
    classifications: ["physicalExecution"],
    commentary: {
      setup: ["A dangerous runner had a start on {playerName}.", "{playerName} turned to chase an opponent already on the move."],
      high: ["The gap disappeared over the next few strides.", "The recovery brought the runner within reach."],
      medium: ["The distance stayed much the same.", "The chase matched the runner without gaining ground."],
      low: ["The runner stretched the gap.", "Each stride took the opponent farther away."],
    },
    descriptions: {
      high: "{playerName} accelerated quickly enough to close the gap to a dangerous runner.",
      medium: "{playerName} matched the runner's pace but could not quite close the gap.",
      low: "{playerName} was left trailing as the dangerous runner pulled away.",
    },
    vague: "A player sprinted after a runner; the relative pace was hard to judge.",
  },
  {
    id: "aerial-contest", momentType: "physicalTest", attributes: ["jumping", "strength"], pressure: true,
    classifications: ["physicalExecution"],
    commentary: {
      setup: ["{playerName} and an opponent went up together.", "A dropping ball brought {playerName} into an aerial challenge."],
      high: ["The higher jump held through the contact.", "The opponent could not dislodge the player at the top of the jump."],
      medium: ["They reached much the same height.", "Neither player gained a clear physical edge."],
      low: ["The contact displaced the player before the ball arrived.", "The opponent got higher and held the space."],
    },
    descriptions: {
      high: "{playerName} rose above an opponent in a physical aerial contest and held their position through contact.",
      medium: "{playerName} matched the opponent's leap in a physical aerial contest without gaining a clear advantage.",
      low: "{playerName} could not match the opponent's leap and was displaced in the aerial contest.",
    },
    vague: "There was a physical aerial contest; the balance of the duel was unclear.",
  },
  {
    id: "balance-challenge", momentType: "physicalTest", attributes: ["balance", "strength"], pressure: true,
    classifications: ["physicalExecution"],
    commentary: {
      setup: ["{playerName} took a shoulder challenge while shielding the ball.", "An opponent leaned into {playerName} during a carry."],
      high: ["The player's feet stayed set and the ball protected.", "The contact made little difference to the shielding position."],
      medium: ["A stumble cost a step before balance returned.", "The player's weight shifted but there was time to recover."],
      low: ["The challenge knocked the player off balance and exposed the ball.", "The player lost their footing before they could protect possession."],
    },
    descriptions: {
      high: "{playerName} absorbed a shoulder challenge and kept their feet while shielding the ball.",
      medium: "{playerName} staggered under a shoulder challenge but regained balance.",
      low: "{playerName} lost balance under a shoulder challenge and could not protect the ball.",
    },
    vague: "A shoulder challenge tested a player's balance; the details were obscured.",
  },
  {
    id: "repeat-run", momentType: "physicalTest", attributes: ["stamina"], pressure: false,
    classifications: ["physicalRepeatability","physicalExecution"],
    commentary: {
      setup: ["{playerName} set off on another unchallenged recovery run.", "Another recovery effort was needed from {playerName} after several earlier runs."],
      high: ["The pace held from start to finish.", "The last strides looked as strong as the first."],
      medium: ["The run was completed but it took time to recover.", "The pace tailed off as the player caught their breath."],
      low: ["The run broke into a jog well short of the target.", "The legs gave out before the ground was covered."],
    },
    descriptions: {
      high: "{playerName} repeated a recovery run at the same pace after several earlier efforts, without an opponent challenging directly.",
      medium: "{playerName} completed another recovery run after earlier efforts but needed time to catch their breath.",
      low: "{playerName} ran out of legs on another recovery run despite having no opponent challenging directly.",
    },
    vague: "A player made another recovery effort; their remaining energy was difficult to assess.",
  },
  {
    id: "change-direction", momentType: "physicalTest", attributes: ["agility", "balance"], pressure: false,
    classifications: ["physicalExecution"],
    commentary: {
      setup: ["{playerName} changed course in open space.", "With room to move, {playerName} planted a foot to turn."],
      high: ["The turn was sharp and the next stride balanced.", "The change took one step without upsetting the player's stride."],
      medium: ["An extra step was needed to steady the turn.", "The turn was made but the player's weight took a moment to settle."],
      low: ["The planted foot slipped and the player lost balance.", "The player lost their footing as the direction changed."],
    },
    descriptions: {
      high: "{playerName} changed direction sharply in open space while keeping their weight balanced.",
      medium: "{playerName} changed direction in open space but needed an extra step to regain balance.",
      low: "{playerName} slipped while changing direction in open space and lost their footing.",
    },
    vague: "A player changed direction; their footwork was hard to isolate.",
  },
  {
    id: "decision-under-pressure", momentType: "mentalResponse", attributes: ["decisionMaking", "composure"], pressure: true,
    classifications: ["decisionMaking","pressureResponse"],
    commentary: {
      setup: ["Defenders converged on {playerName}.", "{playerName} had to choose quickly as the space closed."],
      high: ["The first choice was the open teammate.", "The ball went immediately to the available runner."],
      medium: ["The player paused and chose a safe route.", "A brief hesitation left the conservative option."],
      low: ["The player rushed into a blocked route despite a free option.", "The unmarked teammate was overlooked and the chosen lane was closed."],
    },
    descriptions: {
      high: "{playerName} stayed calm as defenders closed in and selected the open teammate immediately.",
      medium: "{playerName} hesitated as defenders closed in, then settled for a safe option.",
      low: "{playerName} panicked as defenders closed in and chose a blocked option instead of the free teammate.",
    },
    vague: "A player faced a choice with defenders closing; the decision was difficult to read.",
  },
  {
    id: "unhurried-decision", momentType: "mentalResponse", attributes: ["decisionMaking", "anticipation"], pressure: false,
    classifications: ["decisionMaking"],
    commentary: {
      setup: ["{playerName} had time to look over the options.", "The nearest opponent stood off {playerName}."],
      high: ["The choice anticipated a run into space.", "The open route was found before the runner arrived."],
      medium: ["The choice kept things moving along a predictable route.", "There was time for more, but the obvious route was taken."],
      low: ["The player delayed and chose a lane that had closed.", "The open route went unused while the blocked one drew the pass."],
    },
    descriptions: {
      high: "{playerName} used the available time to anticipate the next run and choose the open option.",
      medium: "{playerName} had time to survey the options but chose a predictable route.",
      low: "{playerName} had time to survey the options but reacted late and chose the blocked route.",
    },
    vague: "A player surveyed the available options; the reasoning was unclear from this angle.",
  },
  {
    id: "teammate-direction", momentType: "mentalResponse", attributes: ["leadership"], pressure: false,
    classifications: ["noConclusion"],
    commentary: {
      setup: ["Play paused with {playerName} addressing teammates.", "{playerName} used a quiet moment to give instructions."],
      high: ["The message was clear enough for the group to act on straight away.", "Teammates moved into place on the first call."],
      medium: ["A second call was needed before the instruction landed.", "Some teammates needed the direction repeated."],
      low: ["Conflicting calls left the group uncertain.", "The teammates moved in different directions after the call."],
    },
    descriptions: {
      high: "{playerName} used a pause in play to give teammates clear, useful directions.",
      medium: "{playerName} offered teammates directions during a pause, though the message needed repeating.",
      low: "{playerName} gave conflicting directions during a pause in play and confused teammates.",
    },
    vague: "A player addressed teammates during a pause; the message was difficult to hear.",
  },
  {
    id: "support-run", momentType: "tacticalDecision", attributes: ["offTheBall", "teamwork"], pressure: false, outfieldOnly: true,
    classifications: ["offBallMovement"],
    commentary: {
      setup: ["The ball carrier looked for help from {playerName}.", "{playerName} had space to offer a passing lane."],
      high: ["The run opened an immediate outlet.", "The timing kept a clear lane to the ball carrier."],
      medium: ["The run came just after the lane began to close.", "The outlet appeared, but too late for the first pass."],
      low: ["The expected run never came and the carrier was isolated.", "The carrier was left without a passing lane."],
    },
    descriptions: {
      high: "{playerName} timed a supporting run into free space to offer the ball carrier a clear passing lane.",
      medium: "{playerName} moved to support the ball carrier but arrived after the clearest passing lane had closed.",
      low: "{playerName} failed to make the supporting run into free space and left the ball carrier isolated.",
    },
    vague: "A supporting run developed away from the ball; its timing was hard to assess.",
  },
  {
    id: "press-trigger", momentType: "tacticalDecision", attributes: ["pressing", "teamwork"], pressure: true, outfieldOnly: true,
    classifications: ["offBallMovement"],
    commentary: {
      setup: ["The front line stepped up around {playerName}.", "{playerName} had a cue to join the team press."],
      high: ["The correct receiver was closed as teammates blocked the exits.", "The pressure arrived in step with the rest of the unit."],
      medium: ["The close-down came a beat behind the rest.", "The player joined, but the pressing line briefly lost its shape."],
      low: ["The wrong opponent drew the press and a lane opened.", "The close-down left a route through the middle."],
    },
    descriptions: {
      high: "{playerName} read the pressing trigger and closed the correct opponent as teammates squeezed the passing lanes.",
      medium: "{playerName} joined the press but arrived slightly out of sync with teammates.",
      low: "{playerName} pressed the wrong opponent and opened a passing lane through the team.",
    },
    vague: "Players moved into a press; their coordination was difficult to judge.",
  },
  {
    id: "runner-marking", momentType: "tacticalDecision", attributes: ["marking", "defensiveAwareness"], pressure: true, outfieldOnly: true,
    classifications: ["offBallMovement"],
    commentary: {
      setup: ["A runner cut through traffic alongside {playerName}.", "{playerName} had a marking job in a crowded channel."],
      high: ["The runner stayed covered throughout the movement.", "The marking took away the passing route."],
      medium: ["The runner found a sliver of separation before the marker recovered.", "Contact was briefly lost but the marker stayed close."],
      low: ["The runner slipped clear into an open passing lane.", "The marker lost the runner in the crowd."],
    },
    descriptions: {
      high: "{playerName} stayed with a dangerous runner through the crowd and denied the passing route.",
      medium: "{playerName} stayed close to a dangerous runner but briefly lost the ideal marking position.",
      low: "{playerName} lost the dangerous runner through the crowd and left the passing route open.",
    },
    vague: "A player tracked a runner through traffic; the defensive relationship was obscured.",
  },
  {
    id: "cover-position", momentType: "tacticalDecision", attributes: ["positioning", "defensiveAwareness"], pressure: false,
    classifications: ["offBallMovement"],
    commentary: {
      setup: ["{playerName} had time to take a covering position.", "Before the attack developed, {playerName} adjusted behind play."],
      high: ["The position closed the route behind the line.", "The cover was in place before the danger reached it."],
      medium: ["A late step was still needed to cover the space.", "The first position needed correcting as the attack approached."],
      low: ["The chosen position left a channel open.", "The cover settled too far from the space under threat."],
    },
    descriptions: {
      high: "{playerName} used the time before the attack developed to take an effective covering position.",
      medium: "{playerName} took a covering position before the attack developed but needed a late adjustment.",
      low: "{playerName} had time to set the covering position but left a visible gap before the attack developed.",
    },
    vague: "A player adjusted their covering position; the relation to the developing attack was unclear.",
  },
  {
    id: "shape-communication", momentType: "tacticalDecision", attributes: ["teamwork", "defensiveAwareness"], pressure: true,
    classifications: ["noConclusion"],
    commentary: {
      setup: ["An attack was closing on the line around {playerName}.", "{playerName} tried to organise the line as opponents advanced."],
      high: ["The line moved together and shut the gap.", "Teammates adjusted in time to close the route."],
      medium: ["Some teammates understood the call quicker than others.", "The line adjusted in two stages."],
      low: ["The gap remained and teammates were left exposed.", "The call failed to bring the line together."],
    },
    descriptions: {
      high: "{playerName} coordinated the defensive line as an attack approached, closing the dangerous gap.",
      medium: "{playerName} tried to coordinate the defensive line as an attack approached, with mixed understanding among teammates.",
      low: "{playerName} failed to coordinate the defensive line as an attack approached, leaving teammates exposed.",
    },
    vague: "The defensive line adjusted to an approaching attack; individual contributions were hard to separate.",
  },
  {
    id: "response-to-mistake", momentType: "characterReveal", attributes: ["composure", "professionalism"], pressure: true,
    classifications: ["pressureResponse"],
    commentary: {
      setup: ["{playerName} had just made a costly mistake.", "The play continued after an error by {playerName}."],
      high: ["Attention went straight back to the next action.", "The player reset immediately and took up position."],
      medium: ["There was a flash of frustration before the player settled.", "The reaction took a moment, then attention returned to play."],
      low: ["The argument continued as the next action began.", "The player was still dwelling on the error when play moved on."],
    },
    descriptions: {
      high: "{playerName} responded to a costly mistake by refocusing immediately and preparing for the next action.",
      medium: "{playerName} showed frustration after a costly mistake, then settled back into the next action.",
      low: "{playerName} dwelled on a costly mistake and was still arguing when the next action began.",
    },
    vague: "A player reacted to a mistake; their response was difficult to interpret.",
  },
  {
    id: "response-to-instruction", momentType: "characterReveal", attributes: ["professionalism", "teamwork"], pressure: false,
    classifications: ["noConclusion"],
    commentary: {
      setup: ["During a pause, a coach gave {playerName} an instruction.", "{playerName} received a specific adjustment from the touchline."],
      high: ["The change appeared on the next attempt.", "The player listened and followed the new instruction immediately."],
      medium: ["A reminder was needed before the change appeared.", "The player acknowledged the call and applied it at the second prompt."],
      low: ["The instruction was brushed aside and the error repeated.", "The next attempt repeated the mistake the coach had just addressed."],
    },
    descriptions: {
      high: "{playerName} listened to an instruction during a pause and applied the change at the next opportunity.",
      medium: "{playerName} acknowledged an instruction during a pause but needed a reminder before applying it.",
      low: "{playerName} dismissed an instruction during a pause and repeated the same avoidable mistake.",
    },
    vague: "A player received an instruction; the response was difficult to assess.",
  },
];

/** Every candidate preserves the action's pressure, contributors and quality band. */
export function momentWording(action: MomentAction, band: "high" | "medium" | "low"): string[] {
  return [action.descriptions[band], ...action.commentary.setup.flatMap(setup =>
    action.commentary[band].map(outcome => setup + " " + outcome))];
}
