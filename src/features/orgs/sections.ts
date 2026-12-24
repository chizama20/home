// The areas of an org, each a route under /[orgSlug] (PLAN.md §7 navigation).
export const ORG_SECTIONS = [
  "dash",
  "shifts",
  "my-shifts",
  "open-shifts",
  "time",
  "residents",
  "team",
  "settings",
] as const;

export type OrgSection = (typeof ORG_SECTIONS)[number];

// "/" showing the org picker even when a last org is remembered (the account
// menu's "Switch organization"). A query param, not a route: every top-level
// segment that isn't reserved is an org slug.
export const ORG_PICKER_PARAM = "pick";
export const ORG_PICKER_PATH = `/?${ORG_PICKER_PARAM}=1`;

// Where an org link points. Dash is the landing page for every role.
export const orgPath = (slug: string, section: OrgSection = "dash") =>
  `/${slug}/${section}`;

// Pages one level below a section, e.g. Settings → Homes.
export const SUB_PAGES = {
  homes: { section: "settings", label: "Homes" },
  // The admin Requests inbox in full (Dash shows the first few).
  requests: { section: "dash", label: "Requests" },
  // The member's own weekly free hours (Step 7a).
  availability: { section: "my-shifts", label: "My availability" },
  // The member's own time-off requests (Step 7b).
  "time-off": { section: "my-shifts", label: "Time off" },
  // Who opened resident records, org-wide (admins, Step 10a).
  "access-log": { section: "residents", label: "Access log" },
  // Pay periods approved for payroll (admins, Step 9a).
  timesheets: { section: "time", label: "Timesheets" },
  // The pay period (admins, Step 9a).
  payroll: { section: "settings", label: "Payroll" },
  // Who funds residents' care, and each agency's rights office (admins,
  // sub-step F).
  agencies: { section: "settings", label: "Funding agencies" },
} as const satisfies Record<string, { section: OrgSection; label: string }>;

export type SubPage = keyof typeof SUB_PAGES;

export const subPagePath = (slug: string, page: SubPage) =>
  `${orgPath(slug, SUB_PAGES[page].section)}/${page}`;

const SUB_PAGE_NAMES = Object.keys(SUB_PAGES) as SubPage[];

// The sub-page behind a URL segment under `section`, or null.
export const findSubPage = (
  section: string | undefined,
  segment: string | undefined,
): SubPage | null =>
  SUB_PAGE_NAMES.find(
    (page) => page === segment && SUB_PAGES[page].section === section,
  ) ?? null;
