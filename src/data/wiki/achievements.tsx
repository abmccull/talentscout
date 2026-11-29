import type { WikiArticle } from "@/components/game/wiki/wikiTypes";
import {
  SectionBlock,
  Para,
  Tag,
  Table,
  Subheading,
  BulletList,
  InfoCard,
  GridCards,
} from "./components";
import { ACHIEVEMENTS, type AchievementCategory } from "@/lib/achievements";
import { isAchievementAvailableForBuild } from "@/stores/gameScreenScope";

const AVAILABLE_ACHIEVEMENTS = ACHIEVEMENTS.filter((achievement) =>
  isAchievementAvailableForBuild(achievement.id),
);

function categoryCount(category: AchievementCategory): string {
  return String(
    AVAILABLE_ACHIEVEMENTS.filter((achievement) => achievement.category === category)
      .length,
  );
}

const AVAILABLE_HIDDEN_ACHIEVEMENT_COUNT = AVAILABLE_ACHIEVEMENTS.filter(
  (achievement) => achievement.category === "hidden",
).length;

// ─── Achievements ───────────────────────────────────────────────────────────

const hiddenHints: Record<string, string> = {
  "blind-faith": "How strongly would you back a prospect on a thin file?",
  "triple-storyline": "Watch how several stories unfold in the same season.",
  "survived-firing": "Losing a job can be the start of another chapter.",
  "marathon": "Keep the same career going through another season.",
  "speedrun": "How quickly can you reach the top?",
  "against-all-odds": "Try a scenario with a difficult starting position.",
  "watchlist-10": "Keep a working list of prospects worth another look.",
  "streak-5": "Build a run of reports that clubs act on.",
};
const availableHints = AVAILABLE_ACHIEVEMENTS.filter(achievement => achievement.hidden && hiddenHints[achievement.id]);

export const achievementsArticles: WikiArticle[] = [
  // ── Achievement Categories ──────────────────────────────────────────────
  {
    slug: "achievement-categories",
    title: "Achievement Categories",
    category: "achievements",
    order: 0,
    summary:
      `${AVAILABLE_ACHIEVEMENTS.length} attainable achievements across 8 categories and 5 rarity tiers.`,
    searchText:
      `Achievement gallery. ${AVAILABLE_ACHIEVEMENTS.length} attainable achievements. ${AVAILABLE_ACHIEVEMENTS.filter(item => !item.hidden).map(item => item.name).join(". ")}.`,
    content: (
      <SectionBlock>
        <Para>
          This edition features{" "}
          <Tag color="emerald">{AVAILABLE_ACHIEVEMENTS.length} attainable achievements</Tag>{" "}
          across 8 categories and 5 rarity tiers. Achievements track your
          progress from first observations through long-term youth scouting,
          relationships, world knowledge, finances, leadership, and recovery.
        </Para>
        <Subheading>Rarity Tiers</Subheading>
        <Table
          headers={["Tier", "Description"]}
          rows={[
            ["Common", "Basic milestones most players will reach naturally"],
            ["Uncommon", "Requires deliberate effort or moderate progression"],
            ["Rare", "Significant accomplishments requiring sustained play"],
            ["Epic", "Exceptional feats that only dedicated players achieve"],
            ["Legendary", "The rarest achievements in the game"],
          ]}
        />
        <Subheading>Categories</Subheading>
        <Table
          headers={["Category", "Count", "Focus"]}
          rows={[
            ["Getting Started", categoryCount("gettingStarted"), "First steps and early milestones"],
            ["Career Milestones", categoryCount("careerMilestones"), "Long-term career progression"],
            ["Scouting Excellence", categoryCount("scoutingExcellence"), "Observation, reporting, discovery, and alumni"],
            [
              "Specialization Mastery",
              categoryCount("specializationMastery"),
              "Youth mastery, equipment, and varied evidence contexts",
            ],
            ["World Explorer", categoryCount("worldExplorer"), "International scouting"],
            ["Observation & Network", categoryCount("matchAnalysis"), "Observation depth and relationships"],
            ["Financial", categoryCount("financial"), "Earning, saving, infrastructure, and agency growth"],
            ["Hidden & Challenge", categoryCount("hidden"), "Secret achievements"],
          ]}
        />
        <InfoCard title="Progress Tracking" color="blue">
          Many achievements track cumulative progress — reports submitted,
          matches attended, countries visited. Check the Achievements screen
          regularly to see how close you are to the next milestone.
        </InfoCard>
      </SectionBlock>
    ),
    related: [
      "hidden-achievements",
      "the-game-loop",
      "career-tiers",
      "reputation",
    ],
    tags: [
      "achievements",
      "rarity",
      "categories",
      "milestones",
      "progress",
      "common",
      "legendary",
    ],
  },

  // ── Hidden Achievements ─────────────────────────────────────────────────
  {
    slug: "hidden-achievements",
    title: "Hidden Achievements",
    category: "achievements",
    order: 1,
    summary:
      `${AVAILABLE_HIDDEN_ACHIEVEMENT_COUNT} secret achievements that are not revealed until unlocked.`,
    searchText:
      availableHints.map(({ id, name }) => `${name}. ${hiddenHints[id]}`).join(" "),
    content: (
      <SectionBlock>
        <Para>
          There are{" "}
          <Tag color="amber">{AVAILABLE_HIDDEN_ACHIEVEMENT_COUNT} hidden achievements</Tag> in
          TalentScout. These achievements are not visible in the achievement
          list until you unlock them. Each one rewards unconventional play or
          reaching extreme milestones.
        </Para>
        <Subheading>Hints (No Full Spoilers)</Subheading>
        <GridCards>
          {availableHints.map(({ id, name }) => (
            <InfoCard key={id} title={name} color="amber">{hiddenHints[id]}</InfoCard>
          ))}
        </GridCards>
        <InfoCard title="Exploration Encouraged" color="blue">
          Hidden achievements reward exploration and experimentation. Do not be
          afraid to try unusual strategies or make bold decisions. Some can only
          be triggered by sequences that seem counterintuitive at first.
        </InfoCard>
      </SectionBlock>
    ),
    related: [
      "achievement-categories",
      "the-game-loop",
      "conviction-levels",
      "career-tiers",
    ],
    tags: [
      "hidden",
      "secret",
      "challenge",
      "blind-faith",
      "speedrun",
      "marathon",
      "streak",
    ],
  },
];
