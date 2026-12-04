import type { EyeTestMark, GameState, ReflectionJournalEntry } from "../core/types";
import { interpretationsForFieldFact, type WitnessedFieldAccount } from "../fieldwork/account";
import type { OfficialFieldworkAccount } from "./officialFieldworkTypes";

/** Only actually recorded and marked accounts are available to a colleague with the same physical source. */
const gameDateStamp = (game:GameState) => game.lastSaved || Date.now();
export function officialRecordingJournal(game:GameState, account:OfficialFieldworkAccount):ReflectionJournalEntry {
  const fieldAccounts:WitnessedFieldAccount[]=[];
  const eyeTestMarks:EyeTestMark[]=[];
  const marked=new Set(account.marks);
  const aliases=new Map<string,number>();
  const alias=(id:string) => { let value=aliases.get(id); if (value===undefined) { value=aliases.size+1; aliases.set(id,value); } return value; };
  for (const spell of account.spells) for (const fact of spell.accounts) {
    if (!marked.has(fact.id) || fact.publicSheet) continue;
    const subject={playerId:fact.playerId,alias:alias(fact.playerId),label:fact.playerName};
    const witnessed: WitnessedFieldAccount = {sourceId:account.fixtureId,phaseIndex:spell.index,minute:fact.minute,factId:fact.id,
      text:fact.detail, subject, vantage:fact.vantage,problemId:fact.problemId,
      others:fact.people.filter(p => p.id!==fact.playerId).map(p=>({label:p.name,alias:alias(p.id)}))};
    fieldAccounts.push(witnessed);
    const read=account.readings?.[fact.id];
    const supported = interpretationsForFieldFact(witnessed);
    eyeTestMarks.push({id:"note:"+fact.id,clipId:"field:"+account.fixtureId+":"+spell.index,phaseIndex:spell.index,
      playerId:fact.playerId,frameIndex:0,witnessedMinute:fact.minute,factId:fact.id,description:fact.playerName+" · "+fact.detail,
      supported,interpretation:"noConclusion",confidence:"tentative",reaction:read?.reaction ?? "interesting",
      nextTest:read?.nextTest ?? "", note:read?.note});
  }
  const id="official-recording/"+account.fixtureId;
  return {id,sessionId:id,activityType:"attendMatch",week:game.currentWeek,season:game.currentSeason,
    watchSourceId:account.fixtureId,recordedForStaff:true,playerIds:[...new Set(eyeTestMarks.map(m=>m.playerId))],
    createdAt:gameDateStamp(game),notes:[],hypotheses:[],fieldAccounts,eyeTestMarks};
}
