import { OFFICE_TIERS } from "@/engine/finance/agency";
import type { OfficeTier } from "@/engine/core/types";
import { MAX_RETAINERS_BY_TIER } from "@/engine/finance/agencyCapacity";
import { getSatelliteSetupCost, SATELLITE_MONTHLY_COST } from "@/engine/finance/internationalExpansion";
import { pounds, retainerRows } from "./financeDisplay";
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

// ─── Agency Management ──────────────────────────────────────────────────────

const officeNames: Record<OfficeTier, string> = {
  home: "Home Office", coworking: "Coworking Space", small: "Small Office",
  professional: "Professional Office", hq: "Headquarters",
};
const officeRows = Object.values(OFFICE_TIERS).map(office => [
  officeNames[office.tier], pounds.format(office.monthlyCost), office.tier === "home" ? "1 trainee" : String(office.maxEmployees),
  `+${Math.round(office.qualityBonus * 100)} points`,
]);
const capacityRows = Object.entries(MAX_RETAINERS_BY_TIER).map(([tier, capacity]) => [`Tier ${tier}`, String(capacity)]);

export const agencyArticles: WikiArticle[] = [
  // ── Agency Overview ─────────────────────────────────────────────────────
  {
    slug: "agency-overview",
    title: "Agency Overview",
    category: "agency",
    order: 0,
    summary:
      "Running your own scouting agency: office tiers, capacity, overhead, and the path from home office to headquarters.",
    searchText:
      `Office tier, monthly rent, staff capacity and quality bonus. ${officeRows.map(row => row.join(" ")).join(". ")}.`,
    content: (
      <SectionBlock>
        <Para>
          Independent scouts can grow from a solo operation into a full scouting
          agency. Your <Tag color="emerald">office tier</Tag> determines how
          many employees you can hire, the quality of work your team produces,
          and your monthly overhead.
        </Para>
        <Table
          headers={["Office Tier", "Cost/Month", "Capacity", "Staff Lead Quality"]}
          rows={officeRows}
        />
        <Para>
          Moving to a higher rent requires a deposit equal to one month&apos;s rent.
          A smaller office needs room for your current staff.
        </Para>
        <InfoCard title="Club Scouts" color="amber">
          The agency system is only available to independent scouts. Club scouts
          operate within their club&apos;s existing infrastructure and do not
          manage offices or employees directly.
        </InfoCard>
      </SectionBlock>
    ),
    related: [
      "agency-employees",
      "agency-clients",
      "satellite-offices",
      "income-sources",
      "expenses-overview",
      "career-tiers",
    ],
    tags: ["agency", "office", "independent", "capacity", "overhead"],
  },

  // ── Agency Employees ────────────────────────────────────────────────────
  {
    slug: "agency-employees",
    title: "Agency Employees",
    category: "agency",
    order: 1,
    summary:
      "Hire scouts, analysts, administrators, relationship managers, and mentees. Each role has different costs, duties, morale, and fatigue.",
    searchText:
      "Your agency can employ five types of staff, each serving a distinct function. Scout employees handle direct coverage, analysts improve data interpretation, administrators steady the schedule, relationship managers maintain contacts, and mentees grow into bigger roles over time. Each employee has morale, fatigue, experience, and a standard of work that changes with workload and agency success. If morale drops too low employees may resign. Strong staff produce better work but command higher salaries. The number of employees you can hire is capped by your office tier capacity.",
    content: (
      <SectionBlock>
        <Para>
          Your agency can employ five types of staff, each serving a distinct
          function. The number of employees you can hire is capped by your
          office tier capacity. Compare applicants by their skills, experience,
          regional knowledge and monthly salary in Office &amp; Staff. The home office has one trainee place.
        </Para>
        <Table
          headers={["Role", "Function"]}
          rows={[
            ["Scout", "Produces observation reports autonomously"],
            ["Analyst", "Improves data quality and statistical analysis"],
            ["Administrator", "Reduces overhead, handles scheduling"],
            [
              "Relationship Manager",
              "Maintains contacts, negotiates retainers",
            ],
            ["Mentee", "Junior staff who learn and improve over time"],
          ]}
        />
        <Subheading>Weekly Processing</Subheading>
        <Para>
          Every week your staff form shifts with workload and agency
          performance:
        </Para>
        <BulletList
          items={[
            <>
              <span className="font-medium text-zinc-200">Morale</span> —
              fluctuates based on workload and agency success. If morale drops
              too low the employee may resign.
            </>,
            <>
              <span className="font-medium text-zinc-200">Fatigue</span> —
              accumulates from assignments and recovers during light weeks.
            </>,
            <>
              <span className="font-medium text-zinc-200">Experience (XP)</span>{" "}
              — earned from completed tasks, gradually improving the
              employee&apos;s quality rating.
            </>,
          ]}
        />
        <InfoCard title="Mentees" color="emerald">
          Assign a trainee to fieldwork or fund training to improve their skills.
          Once they qualify, you can offer a full scout&apos;s salary from a staffed office at agency tier 3.
          Their track record follows them through promotion and departure.
        </InfoCard>
      </SectionBlock>
    ),
    related: [
      "agency-overview",
      "agency-clients",
      "expenses-overview",
      "satellite-offices",
    ],
    tags: [
      "employees",
      "hiring",
      "morale",
      "salary",
      "scout",
      "analyst",
      "mentee",
    ],
  },

  // ── Agency Clients ──────────────────────────────────────────────────────
  {
    slug: "agency-clients",
    title: "Agency Clients & Retainers",
    category: "agency",
    order: 2,
    summary:
      "Retainer contracts with clubs provide steady income. Five tiers from Basic to Platinum, with quarterly renewals based on satisfaction.",
    searchText:
      `Retainer tiers, base monthly fee ranges and required reports. ${retainerRows.map(row => row.join(" ")).join(". ")}. Maximum retainers by independent tier: ${capacityRows.map(row => row.join(" ")).join(". ")}.`,
    content: (
      <SectionBlock>
        <Para>
          Retainer contracts are the backbone of a stable independent scouting
          agency. Clubs hire your agency on a retainer basis, paying a monthly
          fee in exchange for a guaranteed number of scouting reports.
        </Para>
        <Table
          headers={["Tier", "Base Monthly Fee", "Reports Required"]}
          rows={retainerRows}
        />
        <Subheading>Retainer Capacity by Tier</Subheading>
        <Table
          headers={["Independent Tier", "Max Retainers"]}
          rows={capacityRows}
        />
        <Subheading>Quarterly Renewal</Subheading>
        <Para>
          Retainers are reviewed every quarter based on how the client feels
          about the work:
        </Para>
        <BulletList
          items={[
            <>
              Strong satisfaction can lift the club into a richer tier.
            </>,
            <>
              Steady satisfaction usually keeps the current deal in place.
            </>,
            <>
              A cold relationship can end the retainer altogether.
            </>,
          ]}
        />
        <InfoCard title="Satisfaction Drivers" color="blue">
          Client satisfaction is driven by report quality, timeliness, and
          whether your recommendations lead to successful transfers. Prioritise
          your retainer clients&apos; requests to maintain healthy renewals.
        </InfoCard>
      </SectionBlock>
    ),
    related: [
      "agency-overview",
      "agency-employees",
      "income-sources",
      "report-quality",
      "career-tiers",
    ],
    tags: [
      "retainer",
      "clients",
      "contracts",
      "satisfaction",
      "renewal",
      "income",
    ],
  },

  // ── Satellite Offices ───────────────────────────────────────────────────
  {
    slug: "satellite-offices",
    title: "Satellite Offices",
    category: "agency",
    order: 3,
    summary:
      "Expand your scouting coverage by opening and staffing an overseas office.",
    searchText:
      "Independent tier 4 unlocks satellite offices. Each region has an opening fee and monthly rent. Assign local staff to improve the quality of their leads.",
    content: (
      <SectionBlock>
        <Para>
          Satellite offices let you extend your scouting reach into foreign
          countries, establishing a permanent presence that improves the quality
          of leads from staff stationed there.
        </Para>
        <GridCards>
          <InfoCard title="Setup Cost" color="amber">
            Setup varies by region. Opening in Brazil costs {pounds.format(getSatelliteSetupCost("brazil"))}, compared with {pounds.format(getSatelliteSetupCost("england"))} in England.
          </InfoCard>
          <InfoCard title="Monthly Upkeep" color="amber">
            {pounds.format(SATELLITE_MONTHLY_COST)} per month to maintain the office and its operations.
          </InfoCard>
          <InfoCard title="Quality Bonus" color="emerald">
            Stationed employees gain 10 points on the quality of leads they produce.
          </InfoCard>
          <InfoCard title="Staff Capacity" color="blue">
            Up to 3 employees can be stationed at each satellite office.
          </InfoCard>
        </GridCards>
        <Subheading>Requirements</Subheading>
        <BulletList
          items={[
            "Reach Tier 4 on the independent career path.",
            "Choose an available region and cover its opening fee.",
          ]}
        />
        <InfoCard title="Strategy Tip" color="emerald">
          International expansion is a late-game strategy best pursued once your
          core agency is profitable. Choose a country where your staff can work regularly enough to justify the monthly rent.
        </InfoCard>
      </SectionBlock>
    ),
    related: [
      "agency-overview",
      "agency-employees",
      "international-offices",
      "familiarity",
      "countries-leagues",
      "expenses-overview",
    ],
    tags: [
      "satellite",
      "international",
      "expansion",
      "office",
      "overseas",
      "quality",
    ],
  },
];
