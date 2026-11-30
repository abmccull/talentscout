# Observation and scout career playtest

Use the same build, opening seed and starting skill allocation for each pair. Record the build SHA and world seed with the results. Eight participants complete the exercise individually before discussing it in pairs. Include football fans with different levels of tactical knowledge. Give at least one pair the untimed frame transcript and keyboard controls first. Alternate the order for the other pairs. Keep the participants' scout names fictional.

## First watch

1. Give the participant control at the opening observation. Say “Watch this possession. Who would you spend another afternoon watching? Show me what made you think that.” Let them replay, step, mark any shirt or leave a lead open.
2. Ask them to show the precise frame, describe the action, state their interpretation and confidence, and name something they would need to see next week. Write down their wording before offering any interpretation of your own.
3. In an unfamiliar possession, ask “Do you see anything that bears on your earlier observation?” Record the actor, frame and what they saw. A plausible competing interpretation counts when the movement supports it.
4. Ask them to find their original mark in the dossier and cite it in an assessment. Record whether they can distinguish the witnessed fact, the private note, their original judgment and their current advice.

## A week of work

Give the scout two open prospects and one paying assignment. Ask the participant to fit practice or a follow-up into their week while meeting the deadline. Record which other activity they give up, the cost of the week, what attribute they expect to develop and whether they can explain the result after advancing one week. Record time spent on the watch separately from planning.

With a career containing two real offers, ask the scout to advise a prospect who values an opportunity to play. Record the terms they compare, which details they treat as estimates, who they believe decides, and whether the resulting fee and registration make sense. In a club career, ask the participant to identify their own academy's vacancy and choose between a recommendation, a trial, another look or leaving it open.

## Record and interpret

| Anonymous participant | Input and presentation | Exact actor, action and frame | Defensible interpretation | Recognized related movement independently | Work displaced by practice | Offer rationale | Friction or assistance |
| --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | |

The first-round observation target is six of eight participants independently citing a visible action and recognizing a related action in the unfamiliar possession, with at least two defensible interpretations across the group. Score unaided attempts before hints. Record disagreement and accessibility failures.

## Pace and return visits

Include people who have never played a football simulation and people who play or coach football. Record results for each group separately. Give each person their own save to resume over three evenings. Leave settings, the transcript, assisted planning and detailed tools available throughout. Obtain consent before observing or recording a session.

| Evening | Prompt | What to record |
| --- | --- | --- |
| First | Follow anyone you find interesting, save a moment and plan your first working week. | Time to first mark and first week advanced, help requested, unwanted interruptions, any point where the player feels obliged to type or fill a day. |
| Second | Decide how to check your first impression while meeting another commitment. | Choice of opponent and viewpoint, time spent on routine planning, work given up, and whether a return visit changed the original judgment. |
| Third | Resume your own career without a recap from the moderator. | Person or promise recalled unaided, remaining question, decision prompted by career history, and whether the player voluntarily starts another week. |

Use the same passage twice with contrasting opponent pressure in the second session. Ask what the player saw before asking what it meant. For a newer player, listen for a concrete movement in their own words. For an experienced player, listen for the evidence that would make them reconsider. Record when either player recognizes repeated motion without finding a new decision.

During the first session count actions between selecting a shirt and saving the frame, and between arriving in Planner with an existing booking and filling its open days. The intended short route takes one action at each point. Record voluntary exploration separately. Report actual elapsed times, drop-offs and reasons for continuing before setting a pacing target.

## Grounds, movement and film recall

Recruit four newcomers and four experienced football players, coaches or scouts for the three evenings above. Keep the first encounter short. Before revealing a transcript or interpretation, ask “Where did the player look, where did the ball go, and what would you want to see again?” Accept ordinary language. Record the shirt and instant the participant points to. Give participants who choose the accessible presentation the same task through its controls.

| Task | What to record |
| --- | --- |
| Show two different academy grounds, then revisit one in different light. Hide names for the recognition question. | Which place did the scout recognize? What fixed landmark, surface or stand gave it away? |
| Counterbalance a London street game and a São Paulo street game. Later show a second street venue from one of the same cities. | Ask how the space changed the action they looked for. Record named physical details and any mistaken assumptions about the players. |
| Move from a park match to indoor futsal and then to an outdoor tournament. | Which carry, pass, cover run or first touch did they follow? Did the ball, space and available options make visual sense? |
| Replay a marked action from another angle, then watch the same prospect in a separate match. | Can they recover the original moment and explain which visit supplies independent evidence? Record whether they revised their judgment spontaneously. |
| Offer a choice between another watch, using the suggested Planner week and finishing for the evening. | Record the voluntary choice separately from moderator tasks, the elapsed time to first mark and first week, assistance, and unwanted steps. |

Before opening the update to players, look for at least three of the four people in **each** experience group to identify an actor and a visible action unaided and recognize a returning ground by a physical feature. Ask each experienced participant to compare a prospect across venues. At least three should independently name a credible reason why the change in space, pressure or surface limits their conclusion. Record individual failures and reasons beside the timings. A forced replay, click or prompted answer does not count as a voluntary return. Capture release build, viewport, input, presentation and ground/pitch IDs with each anonymized observation.

## Reproduce the calendar comparison

Set `SCOUT_ASSISTED_WEEK_OUTPUT` to a writable JSON file path, then run `npx vitest run --config vitest.release-soak.config.ts tests/release/assistedWeeks.soak.ts`. The two careers use the same seed, starting skills and client decisions. One uses the suggested week and the other books its activities individually. The receipt records all twelve weeks, the players reported on, client fees, skill experience and the reconciled cash ledger. Measure perceived effort and enjoyment separately with the participants above.
