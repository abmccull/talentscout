import { STARTING_CASH } from "@/engine/finance/expenses";
import { LIFESTYLE_TIERS } from "@/engine/finance/lifestyle";
import { OFFICE_TIERS } from "@/engine/finance/agency";
import { SATELLITE_MONTHLY_COST } from "@/engine/finance/internationalExpansion";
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

// ─── Finances & Marketplace ─────────────────────────────────────────────────

export const financesArticles: WikiArticle[] = [
  // ── Income Sources ───────────────────────────────────────────────────────
  {
    slug: "income-sources",
    title: "Income Sources",
    category: "finances",
    order: 0,
    summary:
      "Earn money through salary, marketplace sales, retainers, placements, consulting, and reputation-driven opportunities.",
    searchText:
      "Income arrives from multiple sources depending on your career path. Club scouts receive regular salary and bonuses tied to trust and responsibility. Independent scouts sell reports on the marketplace, earn retainer fees from clubs, collect placement fees when recommended players move, and take consulting contracts. Final prices rise or fall with report quality, conviction, exclusivity, timing, and reputation. New scouts receive a brief early-career cushion so one slow week does not immediately end a save.",
    content: (
      <SectionBlock>
        <Para>
          Income sources differ based on your career path. Club scouts receive a
          regular salary; independent scouts must generate their own revenue
          through multiple channels.
        </Para>

        <Subheading>Salary (Club Path)</Subheading>
        <Table
          headers={["Career Tier", "Weekly Salary Range (£)"]}
          rows={[
            ["Tier 1 (Freelance)", "None"],
            ["Tier 2 (Junior Scout)", "500 - 1,500"],
            ["Tier 3 (Senior Scout)", "1,500 - 4,000"],
            ["Tier 4 (Chief Scout)", "4,000 - 10,000"],
            ["Tier 5 (Sporting Director)", "10,000 - 25,000"],
          ]}
        />
        <Para>
          Weekly salary is converted to a calendar-month equivalent. Twelve
          financial periods are distributed across each competition season.
        </Para>

        <Subheading>Report Marketplace (Independent)</Subheading>
        <Table
          headers={["Conviction", "Base Price Range (£)"]}
          rows={[
            ["Note", "100 - 200"],
            ["Recommend", "200 - 350"],
            ["Strong Recommend", "300 - 500"],
            ["Table Pound", "400 - 650"],
          ]}
        />
        <Para>
          Final price is shaped by report quality, target club tier, transfer
          timing, exclusivity, and your reputation. At Tier 1 a club can offer up to £800 for a copy or £1,600 for exclusive access.
          At Tier 5 those limits reach £1,800 and £3,600.
        </Para>

        <Subheading>Retainer Contracts</Subheading>
        <Table
          headers={["Tier", "Monthly Fee", "Reports Required"]}
          rows={retainerRows}
        />

        <Subheading>Placement agreements</Subheading>
        <Para>
          On an independent academy offer or an eligible first-team introduction, compare the club’s
          guaranteed registration fee with its lower fee and bonuses. A family may decline an academy
          offer. A senior introduction earns the registration fee only if the named club completes the move.
        </Para>
        <Para>
          Each bonus has a deadline. Check Player Portfolio for the appearances, starts, minutes or
          goals that counted, or the club result and your player’s contribution. A first-resale clause
          pays the agreed share of the selling club’s documented proceeds up to the signed limit.
          The portfolio shows earned fees still owed. The bank balance changes when the club pays.
        </Para>
        <Subheading>Other Income</Subheading>
        <BulletList
          items={[
            <>
              <strong>Consulting:</strong> clubs may hire you for short,
              focused projects such as transfer advice, youth audits, data
              packages, or workshops. The required work and agency tier shape the quote.
              A data specialist can earn up to £2,700 at Tier 4 or £3,000 at Tier 5 on a new consulting project.
            </>,
            <>
              <strong>Specialization bonuses:</strong> monthly income adjustments
              based on your specialization and unique income sources
            </>,
          ]}
        />

        <InfoCard title="Starter Bonuses" color="emerald">
          Your first successful sale and first placement both receive an
          early-career boost. New scouts also receive a short starter stipend
          to bridge the opening weeks.
        </InfoCard>
      </SectionBlock>
    ),
    related: [
      "expenses-overview",
      "report-marketplace",
      "financial-health",
      "career-tiers",
      "career-paths",
    ],
    tags: [
      "income",
      "salary",
      "money",
      "retainer",
      "placement fee",
      "consulting",
      "marketplace",
      "revenue",
    ],
  },

  // ── Expenses ─────────────────────────────────────────────────────────────
  {
    slug: "expenses-overview",
    title: "Expenses",
    category: "finances",
    order: 1,
    summary:
      "Monthly costs include rent, travel, subscriptions, lifestyle, office, employee salaries, loan payments, and insurance.",
    searchText:
      "There are 12 expense periods per season. Costs include lifestyle, travel, subscriptions, office rent, employee salaries, insurance and loan payments.",
    content: (
      <SectionBlock>
        <Para>
          Expenses are deducted alongside income at the same 12 financial
          period closes distributed across the competition season. As you
          advance through career tiers and expand your agency, costs naturally
          increase.
        </Para>

        <Subheading>Recurring expenses by career tier (£)</Subheading>
        <Table
          headers={["Expense", "Tier 1", "Tier 2", "Tier 3", "Tier 4", "Tier 5"]}
          rows={[
            ["Travel (base)", "50", "175", "250", "325", "400"],
            ["Other", "35", "50", "50", "50", "50"],
          ]}
        />

        <Subheading>Lifestyle Costs</Subheading>
        <Table
          headers={["Lifestyle", "Monthly Cost", "Networking Bonus"]}
          rows={Object.values(LIFESTYLE_TIERS).map(({ name, config }) => [
            name, pounds.format(config.monthlyCost), `${config.networkingBonus * 100}%`,
          ])}
        />

        <Subheading>Agency Expenses (Independent Path)</Subheading>
        <BulletList
          items={[
            `Office rent ranges from ${pounds.format(OFFICE_TIERS.home.monthlyCost)} at home to ${pounds.format(OFFICE_TIERS.hq.monthlyCost)} per month at headquarters.`,
            "Payroll uses the monthly salaries agreed with your employees.",
            "Insurance costs £50 per employee per month.",
            `Each satellite office costs ${pounds.format(SATELLITE_MONTHLY_COST)} per month.`,
          ]}
        />

        <Subheading>Other Costs</Subheading>
        <BulletList
          items={[
            "International travel surcharge: £100 when abroad",
            "Subscriptions: based on equipment loadout",
            "Loan payments: deducted based on active loan terms",
            "NPC scout salaries (Tier 4+): £500 per scout at Tier 4, £2,000 at Tier 5",
          ]}
        />
      </SectionBlock>
    ),
    related: [
      "income-sources",
      "loans-credit",
      "financial-health",
      "agency-overview",
      "satellite-offices",
    ],
    tags: [
      "expenses",
      "costs",
      "rent",
      "travel",
      "lifestyle",
      "office",
      "salary",
      "budget",
    ],
  },

  // ── Loans & Credit ───────────────────────────────────────────────────────
  {
    slug: "loans-credit",
    title: "Loans & Credit",
    category: "finances",
    order: 2,
    summary:
      "Three loan types help you bridge gaps or invest in growth, with terms shaped by your financial reputation.",
    searchText:
      "Three loan types are available: business funding for growth, equipment financing for tools, and emergency cover for short-term distress. You can only hold one active loan at a time. Better financial discipline improves your terms, while missed payments and prolonged deficits make borrowing more expensive and more restrictive. You can settle the outstanding balance early.",
    content: (
      <SectionBlock>
        <Para>
          Loans provide emergency funding or investment capital, but come with
          monthly interest. You can only hold{" "}
          <Tag color="rose">one active loan</Tag> at a time.
        </Para>

        <Subheading>Loan Types</Subheading>
        <Table
          headers={["Type", "Max Amount (£)", "Base Rate", "Term"]}
          rows={[
            ["Business", "20,000", "5% / month", "12 months"],
            ["Equipment", "10,000", "10% / month", "6 months"],
            ["Emergency", "2,000", "8% / month", "4 months"],
          ]}
        />

        <Subheading>Credit Score System</Subheading>
        <Para>
          Your credit standing affects loan interest rates, approval chances,
          and the amount lenders are willing to offer. Reliable cash
          management improves your terms; missed payments and long negative
          stretches damage them.
        </Para>
        <Table
          headers={["Event", "Credit Impact"]}
          rows={[
            ["Positive balance", "Builds trust with lenders"],
            ["On-time loan repayment", "Improves future terms"],
            ["Completed retainer", "Helps your file"],
            ["Missed payment", "Damages lender confidence"],
            ["Loan default", "Severely damages trust"],
            ["Long negative balance", "Pushes rates and restrictions upward"],
          ]}
        />

        <Subheading>Eligibility Rules</Subheading>
        <BulletList
          items={[
            "Business loans suit expansion when your books are in reasonable shape.",
            "Equipment loans suit tool upgrades and scouting infrastructure.",
            "Emergency loans are easier to access but usually come with harsher terms.",
            "Borrowing power scales with income and existing debt load.",
            "Heavy debt can block fresh borrowing until you stabilise.",
          ]}
        />

        <InfoCard title="Early Repayment" color="emerald">
          You can settle your loan early. The full remaining
          balance shown in Finances must be paid at once.
        </InfoCard>
      </SectionBlock>
    ),
    related: [
      "financial-health",
      "income-sources",
      "expenses-overview",
      "agency-overview",
    ],
    tags: [
      "loans",
      "credit",
      "interest",
      "debt",
      "finance",
      "borrowing",
      "credit score",
    ],
  },

  // ── The Report Marketplace ───────────────────────────────────────────────
  {
    slug: "report-marketplace",
    title: "The Report Marketplace",
    category: "finances",
    order: 3,
    summary:
      "List reports for sale with set pricing. Clubs respond according to need, budget, and the trust your report inspires.",
    searchText:
      "The report marketplace allows independent scouts to sell reports to clubs. List a report with a set price and optional exclusivity or target club. Listings stay active for several weeks before expiring. Clubs weigh report quality, conviction, positional need, age fit, budget, your reputation, and transfer timing before they bid. Exclusive listings command a premium because only one buyer can secure them. Competition, urgency, and market heat all change how quickly offers arrive and how aggressive they become.",
    content: (
      <SectionBlock>
        <Para>
            Independent scouts can sell access to a completed report. Set your
            price and compare the bids. Clubs agree placement fees separately when you introduce a player.
        </Para>

        <Subheading>Listing a Report</Subheading>
        <BulletList
          items={[
            "Set a price that matches your confidence and the player's appeal",
            "Choose exclusive (one buyer only) or open",
            "Optionally target a specific club",
            "Listings remain active for up to 8 weeks",
          ]}
        />

        <Subheading>How Clubs Bid</Subheading>
        <Para>
          Clubs weigh five things before they commit money:
        </Para>
        <Table
          headers={["Factor", "Why it matters"]}
          rows={[
            ["Report quality", "Better craft makes the risk easier to justify"],
            ["Conviction level", "Stronger calls raise the ceiling and the downside"],
            ["Position need", "Urgent gaps create urgency"],
            ["Age fit", "Some clubs buy for now, others buy for the future"],
            ["Budget fit", "Even a good report dies if the fee feels wrong"],
          ]}
        />
        <Para>
          Stronger overall fit produces faster and larger bids. Competition
          from rival buyers can also raise the final offer.
        </Para>

        <Subheading>Market Temperature</Subheading>
        <Table
          headers={["Market", "What it feels like"]}
          rows={[
            ["Cold", "Fewer buyers and flatter prices"],
            ["Normal", "Steady demand and fair offers"],
            ["Hot", "More urgency and stronger bids"],
            ["Deadline", "Fast, emotional bidding with premium pressure"],
          ]}
        />

        <InfoCard title="Pricing Strategy" color="amber">
          Lower prices usually attract more attention, but strong reports can
          justify patience. Busy windows often reward timing as much as talent.
        </InfoCard>
      </SectionBlock>
    ),
    related: [
      "income-sources",
      "conviction-levels",
      "report-quality",
      "after-submission",
      "financial-health",
    ],
    tags: [
      "marketplace",
      "selling",
      "reports",
      "bids",
      "pricing",
      "demand",
      "exclusive",
    ],
  },

  // ── Financial Health ─────────────────────────────────────────────────────
  {
    slug: "financial-health",
    title: "Financial Health",
    category: "finances",
    order: 4,
    summary:
      "Sustained negative balance triggers escalating distress: warnings, cutbacks, staff loss, and eventually bankruptcy.",
    searchText:
      "An independent agency ends its career after four consecutive weekly closing balances below −£10,000. A close at −£10,000 or higher clears the count. Collected placement fees and loan proceeds count toward that week’s closing cash. Pending fees do not. Sustained smaller deficits can trigger cutbacks, staff departures and a forced rebuild. The financial dashboard shows available emergency funding and equipment liquidation.",
    content: (
      <SectionBlock>
        <Para>
          Sustained negative balance triggers an escalating distress system with
          increasingly severe consequences. Understanding this cascade is
          critical to career survival.
        </Para>

        <Subheading>Distress Levels</Subheading>
        <Table
          headers={["Level", "Trigger", "Consequences"]}
          rows={[
            ["Healthy", "Balance positive", "No penalties"],
            [
              "Warning",
              "Negative for 2+ weeks",
              "Inbox warning, -1 credit/week",
            ],
            [
              "Distressed",
              "At or below -£500 for 4+ weeks",
              "Subs cancelled, -2 rep/week",
            ],
            [
              "Critical",
              "At or below -£2,000 for 8+ weeks",
              "Staff quit, lose retainer, -3 rep/week",
            ],
            [
              "Restructuring",
              "At or below -£5,000 for 12+ weeks",
              "Reset to Tier 1, reputation halved, three-week restructuring",
            ],
            [
              "Independent agency closure",
              "Four consecutive weekly closes below −£10,000",
              "The career ends. You can review the final portfolio and accounts.",
            ],
          ]}
        />

        <Para>
          Distress can only escalate <Tag color="amber">one level at a time</Tag>
          . Recovery can begin at a balance of £0, reducing distress
          by one level per qualifying week. Recovery is twice as fast as escalation.
        </Para>

        <Para>
          For an independent agency, the closing balance includes this week’s receipts and expenses.
          Bringing it back to −£10,000 or higher breaks the four-week streak. An unpaid fee still belongs
          in your forecast until the club sends the money.
        </Para>
        <Subheading>Restructuring effects</Subheading>
        <BulletList
          items={[
            "Career tier forced to 1",
            "Equipment returns to the starter loadout",
            "All retainer and consulting contracts terminated",
            "Reputation halved",
            "Unsecured debt is discharged. Operating costs pause for three weeks and you restart with £250.",
          ]}
        />

        <Subheading>Recovery Options</Subheading>
        <BulletList
          items={[
            "Reduce lifestyle tier to lower monthly expenses",
            "Sell equipment for emergency cash (40% of value)",
            "Take emergency consulting work",
            "Take an emergency loan (less restrictive eligibility)",
          ]}
        />

        <GridCards>
          <InfoCard title="Starting Cash" color="blue">
            Casual starts with {pounds.format(STARTING_CASH.casual)}, Normal with {pounds.format(STARTING_CASH.normal)}, Hard with {pounds.format(STARTING_CASH.hard)} and Ironman with {pounds.format(STARTING_CASH.ironman)}. New scouts also
            receive a starter stipend for 4 weeks to help bridge the gap.
          </InfoCard>
          <InfoCard title="Budget Rule of Thumb" color="amber">
            Always maintain at least one month of expenses as a cash buffer.
            A single missed paycheck or unexpected cost can trigger the
            warning cascade.
          </InfoCard>
        </GridCards>
      </SectionBlock>
    ),
    related: [
      "income-sources",
      "expenses-overview",
      "loans-credit",
      "report-marketplace",
      "career-tiers",
    ],
    tags: [
      "financial health",
      "distress",
      "bankruptcy",
      "debt",
      "budget",
      "recovery",
      "broke",
    ],
  },
];
