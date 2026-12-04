const terms: readonly [RegExp, string, string][] = [
  [/\bcut[ -]?back\b/i, "Cutback", "A pass played back from near the end line towards a teammate arriving in front of goal."],
  [/\b(?:far|back) post\b/i, "Far post", "The goalpost farther from the ball when the cross starts."],
  [/\bnear[ -]post\b/i, "Near post", "The goalpost closer to the ball when the cross starts."],
  [/\bbyline\b/i, "Byline", "The line running across the end of the pitch on either side of the goal."],
  [/\b(?:the |double )pivot\b/i, "Pivot", "In midfield, a player who offers a passing link between defence and attack. In futsal the term also describes the high player who receives with their back to goal."],
  [/\b(?:the |an? )(?:six|eight|ten)\b/i, "Six, eight and ten", "Shorthand for a deeper midfielder, a central midfielder and an attacking midfielder. Here the numbers describe jobs on the pitch."],
  [/\b(?:presser|presses|pressing|first press)\b/i, "Pressing", "Closing down an opponent to hurry their next action or take away a passing option."],
  [/\b(?:underlap|overlap)\b/i, "Overlapping and underlapping", "A teammate runs beyond the ball carrier. The outside run is an overlap and the inside run is an underlap."],
  [/\bgoalside\b/i, "Goalside", "Between the opponent and the goal you defend."],
  [/\b(?:lane|channel)\b/i, "Channel or lane", "A strip of space a player can run through or pass into."],
  [/\bback line\b/i, "Back line", "The deepest group of outfield defenders."],
  [/\boutlet\b/i, "Outlet", "A teammate available for a pass that relieves pressure."],
];

export function FieldTerms({text}:{text:string}) {
  const present=terms.filter(([term]) => term.test(text));
  if (!present.length) return null;
  return <details className="mt-2">
    <summary className="w-fit cursor-pointer py-3 text-sm text-[var(--muted-foreground)]">Football terms</summary>
    <dl className="max-w-prose space-y-2 text-sm">{present.map(([,word,meaning]) => <div key={word}>
      <dt className="font-semibold">{word}</dt><dd>{meaning}</dd>
    </div>)}</dl>
  </details>;
}
