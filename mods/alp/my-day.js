// What your lists' rows and their filter share (the lists themselves are dashboard widgets, drawn
// by widgets.js): the filter dialog's chips for a search, a PR's checks, review and Re-review chips, and the
// Claude button that opens a Claude tab on an issue or PR.

import { theme } from "herdr";
import { reReviewOf, reReviewTooltip } from "./re-review.js";
import { hasTerm, termOf, valuesOf } from "./search-terms.js";
import {
  Button,
  Chip,
  DashedMark,
  ICONS,
  NeedsYou,
  ago,
  claudeTooltip,
  fillPrompt,
  noPromptTooltip,
  itemKey,
} from "./ui.js";

/**
 * The chips each card's filter offers, by its search's key: a term each turns on and off. The
 * Daypack's three, then a workspace's Open bugs and Triage bugs (on the Overview and in
 * a widget's settings). Every label in the search gets a chip too, and "+ Label" adds one.
 */
const CARD_CHIPS = {
  review: [
    { term: "review-requested:@me", label: "Review requested" },
    { term: "is:open", label: "Open" },
    { term: "draft:false", label: "Not draft" },
  ],
  myPrs: [
    { term: "author:@me", label: "Mine" },
    { term: "is:open", label: "Open" },
    { term: "draft:false", label: "Not draft" },
  ],
  mine: [
    { term: "assignee:@me", label: "Assigned to me" },
    { term: "is:open", label: "Open" },
    { term: "type:Bug", label: "Bugs only" },
  ],
  bugs: [
    { term: "is:open", label: "Open" },
    { term: "type:Bug", label: "Bugs only" },
  ],
  triage: [
    { term: "is:open", label: "Open" },
    { term: "type:Bug", label: "Bugs only" },
  ],
};

/**
 * A card's filter chips for a search: the card's own, then one per label in it.
 * @param {"review" | "myPrs" | "mine" | "bugs" | "triage"} key The card's search.
 * @param {string} query The search as it stands in the field.
 * @returns {{ term: string, label: string, on: boolean }[]} Each chip's term, label and whether it is on.
 */
export function filterChips(key, query) {
  const labels = valuesOf(query, "label").map((label) => ({ term: termOf("label", label), label: `label ${label}` }));
  return [...CARD_CHIPS[key], ...labels].map((chip) => ({ ...chip, on: hasTerm(query, chip.term) }));
}

/**
 * The chip for a PR's combined check state.
 * @param {object} t The theme.
 * @param {object} pr The PR.
 * @param {string} prefix Keeps the chip's id unique per list.
 * @returns {object | null} The chip, or null when the PR has no checks.
 */
export function checksChip(t, pr, prefix) {
  const id = `${prefix}-ck-${itemKey(pr)}`;
  if (pr.checks === "FAILURE" || pr.checks === "ERROR")
    return NeedsYou("Checks failing").id(id).tooltip("A check failed on this PR");
  if (pr.checks === "PENDING" || pr.checks === "EXPECTED") return Chip("Checks running", { color: t.working });
  if (pr.checks === "SUCCESS") return Chip("Checks pass", { color: t.done });
  return null;
}

/**
 * The Claude button for an issue or PR, a small icon Button. With its prompt set, it shows the Claude mark, and its
 * tooltip starts "Review" (a PR) or "Start" (an issue); a click opens a Claude tab on the item
 * and a middle click opens it in the background. Without one, the mark is dashed and a click
 * opens Settings, where the prompt is set.
 * @param {string} prefix Keeps the button's id unique per list.
 * @param {object} item The issue or PR.
 * @param {{ launch(item: object, options?: { background?: boolean }): void, prompt(kind: string): string,
 *   openSettings?(cx: object): void }} actions
 * @returns {object} The button.
 */
export function ClaudeButton(prefix, item, actions) {
  const id = `${prefix}-go-${itemKey(item)}`;
  const prompt = actions.prompt(item.kind);
  if (!prompt) {
    return Button(id, {
      variant: "icon",
      size: "sm",
      mark: DashedMark(theme()),
      label: "Set prompt",
      tooltip: noPromptTooltip(item.kind),
      onPress: (cx) => actions.openSettings?.(cx),
    });
  }
  return Button(id, {
    variant: "icon",
    size: "sm",
    icon: ICONS.claude,
    picture: true,
    label: item.kind === "pr" ? "Review" : "Start",
    tooltip: claudeTooltip(fillPrompt(prompt, item)),
    onPress: () => actions.launch(item),
    onMiddleClick: (cx) => actions.launch(item, { background: true, cx }),
  });
}

/**
 * The Re-review chip, for a PR whose author asked for your review again after your last review
 * (re-review.js `reReviewOf`); its tooltip gives when, and how you last reviewed.
 * @param {object} pr The PR row, with its review fields.
 * @param {number} now Milliseconds since the epoch.
 * @param {string} prefix Keeps the chip's id unique per list.
 * @returns {object | null} The chip, or null when it isn't a re-review.
 */
export function reReviewChip(pr, now, prefix) {
  const reReview = reReviewOf(pr);
  if (!reReview) return null;
  return NeedsYou("Re-review")
    .id(`${prefix}-rr-${itemKey(pr)}`)
    .tooltip(reReviewTooltip(reReview, ago(Math.max(0, now - reReview.requestedAt))));
}

/**
 * The chip for a PR's review decision: approved, changes requested, or waiting for review.
 * @param {object} t The theme.
 * @param {object} pr The PR.
 * @param {string} prefix Keeps the chip's id unique per list.
 * @returns {object | null}
 */
export function decisionChip(t, pr, prefix = "mp") {
  if (pr.reviewDecision === "APPROVED") return Chip("Approved", { color: t.done });
  if (pr.reviewDecision === "CHANGES_REQUESTED") {
    return NeedsYou("Changes requested")
      .id(`${prefix}-rd-${itemKey(pr)}`)
      .tooltip("A reviewer asked for changes");
  }
  if (pr.reviewDecision === "REVIEW_REQUIRED") return Chip("In review", { color: t.muted });
  return null;
}
