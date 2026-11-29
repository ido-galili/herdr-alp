// Whether a PR asks for your review again after your last review, and what its Re-review chip
// says. No imports, so it runs under `node --test`.
//
// A PR row carries what decides it (data.js `prRow`, sources.js `tableItem`, the demo's PRs):
//   viewer          your login
//   reviewRequests  the PR's open review requests to people, `[{ login, at }]`, each its latest
//   lastReview      your last submitted review, `{ at, state }`, or null when you haven't reviewed

/** How your last review's state reads after "after you". */
export const REVIEW_STATE_WORDS = Object.freeze({
  APPROVED: "approved",
  CHANGES_REQUESTED: "requested changes",
  COMMENTED: "commented",
  DISMISSED: "reviewed",
});

/**
 * A PR's review fields from its timeline (queries.js `REVIEW_ROUNDS`, oldest first): the open
 * review requests to people with their times, and your last submitted review. A request ends
 * when it is removed or when that person submits a review; a pending (unsubmitted) review is
 * left out.
 * @param {{ timelineItems?: { nodes?: object[] } }} node A PR from a search, with its timeline.
 * @param {string | null | undefined} viewer Your login.
 * @returns {{ viewer: string | null, reviewRequests: Array<{ login: string, at: number }>,
 *   lastReview: { at: number, state: string } | null }}
 */
export function reviewFields(node, viewer) {
  const open = new Map();
  let lastReview = null;
  for (const item of node?.timelineItems?.nodes ?? []) {
    if (!item) continue;
    if (item.__typename === "PullRequestReview") {
      const login = item.author?.login;
      if (!login || !item.submittedAt || item.state === "PENDING") continue;
      open.delete(login);
      if (login === viewer) lastReview = { at: Date.parse(item.submittedAt), state: item.state };
      continue;
    }
    const login = item.requestedReviewer?.login;
    if (!login || !item.createdAt) continue;
    if (item.__typename === "ReviewRequestedEvent") open.set(login, Date.parse(item.createdAt));
    else if (item.__typename === "ReviewRequestRemovedEvent") open.delete(login);
  }
  return {
    viewer: viewer ?? null,
    reviewRequests: [...open].map(([login, at]) => ({ login, at })),
    lastReview,
  };
}

/**
 * Whether a PR's author asked for your review again after your last review: an open request to
 * you that is later than your last review. A first request (you haven't reviewed) isn't one.
 * @param {{ viewer?: string | null, reviewRequests?: Array<{ login: string, at: number }>,
 *   lastReview?: { at: number, state: string } | null }} pr The PR row.
 * @returns {{ requestedAt: number, lastReview: string } | null} When the request came and your
 *   last review's state, or null when it isn't a re-review.
 */
export function reReviewOf(pr) {
  const viewer = pr?.viewer;
  const last = pr?.lastReview;
  if (!viewer || !last || !Number.isFinite(last.at)) return null;
  const times = (pr.reviewRequests ?? [])
    .filter((request) => request?.login === viewer && Number.isFinite(request.at))
    .map((request) => request.at);
  const requestedAt = times.length ? Math.max(...times) : null;
  return requestedAt != null && requestedAt > last.at ? { requestedAt, lastReview: last.state } : null;
}

/**
 * The Re-review chip's tooltip, such as "Re-requested 2h ago, after you requested changes".
 * @param {{ lastReview: string }} reReview From `reReviewOf`.
 * @param {string} age How long ago the request came, as ui.js `ago` writes it ("2h").
 * @returns {string}
 */
export function reReviewTooltip(reReview, age) {
  const words = REVIEW_STATE_WORDS[reReview.lastReview] ?? "reviewed";
  return `Re-requested ${age} ago, after you ${words}`;
}
