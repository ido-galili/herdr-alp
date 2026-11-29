// Alp's built-in searches and filters: what Alp's built-in filters search (filters.js), and what
// a Board view shows before it has a filter of its own. They used to be settings of the account and
// of each workspace; since every widget and view carries its own, they are only defaults. No
// imports, so every module (and the tests) can read them.

/** Your lists' built-in searches: Waiting for your review, Your issues and Your open PRs. */
export const DEFAULT_QUERIES = Object.freeze({
  review: "is:pr draft:false is:open review-requested:@me sort:updated-desc",
  mine: "is:issue is:open assignee:@me sort:updated-desc",
  myPrs: "is:pr is:open author:@me draft:false sort:updated-desc",
});

/**
 * The other built-in searches (filters.js `BUILTIN_FILTERS`): Open bugs, To triage, Open PRs and
 * Unassigned in the milestone, each narrowed to the workspace's repository when it runs; the part
 * of a label's name Customer issues counts; Team in flight's filter, in the Board's syntax (the
 * next milestone, whichever that is today); and Your failing PRs and Waiting on CI, which follow
 * the view as your lists do.
 */
export const DEFAULT_SEARCHES = Object.freeze({
  bugs: "is:issue is:open type:Bug",
  triage: "is:issue is:open label:triage",
  prs: "is:pr is:open",
  customer: "customer",
  inFlight: "milestone:@next",
  unassigned: "is:issue is:open no:assignee milestone:{milestone}",
  failingPrs: `${DEFAULT_QUERIES.myPrs} status:failure`,
  waitingOnCi: "is:pr is:open author:@me status:pending sort:updated-desc",
});

/** The priorities Open bugs counts by and the Milestone lists in, most urgent first. */
export const DEFAULT_PRIORITIES = Object.freeze(["Blocker", "Critical", "Major", "Minor"]);

/** The issue field a workspace reads as the priority when its settings name none. */
export const DEFAULT_PRIORITY_FIELD = "Priority";

/** The issue types the Milestone always lists, in this order. */
export const DEFAULT_FEATURE_TYPES = Object.freeze(["Epic", "Story", "Improvement"]);

/**
 * A Board view's filter before it has one of its own: the current iteration, a column for every
 * status that holds an item.
 */
export const DEFAULT_BOARD_VIEW = Object.freeze({ query: "iteration:@current", statuses: Object.freeze([]) });

/** A board's statuses before Settings has read them. */
export const DEFAULT_STATUSES = Object.freeze(["New", "Todo", "In Progress", "In Review", "Done"]);

/**
 * What a board's statuses most likely mean, by their names, as Settings used to guess them when a
 * board was picked: the ones in flight (started, not done or on hold), the ones Your issues hides
 * (the first not started, and the done and on-hold ones), and the one that means on hold.
 * Widgets fall back on these when their Show names no statuses of their own.
 * @param {string[] | null | undefined} statuses The board's status options, in board order.
 * @returns {{ inFlight: string[], mineHidden: string[], holdStatus: string }}
 */
export function guessRoles(statuses) {
  const all = Array.isArray(statuses) && statuses.length ? statuses : [...DEFAULT_STATUSES];
  const matching = (pattern) => all.filter((status) => pattern.test(status));
  const notStarted = matching(/new|todo|to do|backlog|triage|ready/i);
  const started = notStarted.length ? notStarted : all.slice(0, 1);
  const late = /done|closed|hold|block|invalid|tested|cancel|won.?t/i;
  return {
    inFlight: all.filter((status) => !started.includes(status) && !late.test(status)),
    mineHidden: [...new Set([...started.slice(0, 1), ...matching(/done|hold|invalid/i)])],
    holdStatus: matching(/hold/i)[0] ?? "On Hold",
  };
}
