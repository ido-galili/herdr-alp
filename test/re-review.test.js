// Tests for mods/alp/re-review.js (telling a review request that follows your review from a
// first one) and the PR rows that carry its fields. Run with `node --test test/`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { REVIEW_STATE_WORDS, reReviewOf, reReviewTooltip, reviewFields } from "../mods/alp/re-review.js";

const ME = "demo-lead";
const T = (hour) => Date.parse(`2026-11-27T${String(hour).padStart(2, "0")}:00:00Z`);
const ISO = (hour) => new Date(T(hour)).toISOString();

/** A review in a PR's timeline. */
const review = (login, state, hour) => ({
  __typename: "PullRequestReview",
  author: { login },
  state,
  submittedAt: state === "PENDING" ? null : ISO(hour),
});

/** A review request, or its removal, in a PR's timeline. */
const request = (login, hour, removed = false) => ({
  __typename: removed ? "ReviewRequestRemovedEvent" : "ReviewRequestedEvent",
  createdAt: ISO(hour),
  requestedReviewer: login ? { login } : {},
});

/** A PR node with its timeline, oldest first. */
const prNode = (...nodes) => ({ timelineItems: { nodes } });

/** A PR row, as `reviewFields` leaves it. */
const row = (...nodes) => reviewFields(prNode(...nodes), ME);

describe("reReviewOf", () => {
  it("is a re-review when you are asked again after your last review", () => {
    const pr = row(request(ME, 8), review(ME, "CHANGES_REQUESTED", 9), request(ME, 11));
    assert.deepEqual(reReviewOf(pr), { requestedAt: T(11), lastReview: "CHANGES_REQUESTED" });
  });

  it("reads your last review's state, not an earlier one's", () => {
    const pr = row(
      request(ME, 8),
      review(ME, "CHANGES_REQUESTED", 9),
      request(ME, 10),
      review(ME, "COMMENTED", 11),
      request(ME, 12),
    );
    assert.deepEqual(reReviewOf(pr), { requestedAt: T(12), lastReview: "COMMENTED" });
  });

  it("is not one for a first request, before you have reviewed", () => {
    assert.equal(reReviewOf(row(request(ME, 8))), null);
    // Someone else's review doesn't count as yours.
    assert.equal(reReviewOf(row(request(ME, 8), review("lena-k", "APPROVED", 9), request(ME, 10))), null);
  });

  it("is not one when you reviewed after the request", () => {
    assert.equal(reReviewOf(row(request(ME, 8), review(ME, "APPROVED", 9))), null);
    // A row made by hand: the request is older than your review.
    const pr = { viewer: ME, reviewRequests: [{ login: ME, at: T(8) }], lastReview: { at: T(9), state: "APPROVED" } };
    assert.equal(reReviewOf(pr), null);
  });

  it("is not one with no reviews, no requests or no login", () => {
    assert.equal(reReviewOf(row()), null);
    assert.equal(reReviewOf({}), null);
    assert.equal(reReviewOf(null), null);
    const pr = { reviewRequests: [{ login: ME, at: T(10) }], lastReview: { at: T(9), state: "APPROVED" } };
    assert.equal(reReviewOf(pr), null, "no viewer");
  });

  it("is not one when the request to you was removed, or was to someone else", () => {
    assert.equal(reReviewOf(row(review(ME, "APPROVED", 9), request(ME, 10), request(ME, 11, true))), null);
    assert.equal(reReviewOf(row(review(ME, "APPROVED", 9), request("lena-k", 10))), null);
  });

  it("leaves a pending (unsubmitted) review out", () => {
    const pr = row(review(ME, "COMMENTED", 9), request(ME, 10), review(ME, "PENDING", 11));
    assert.deepEqual(reReviewOf(pr), { requestedAt: T(10), lastReview: "COMMENTED" });
  });
});

describe("reviewFields", () => {
  it("keeps each person's open request with its time, and your last review", () => {
    const fields = reviewFields(
      prNode(
        request(ME, 8),
        request("lena-k", 8),
        request("tobi-s", 8),
        review("lena-k", "APPROVED", 9),
        review(ME, "CHANGES_REQUESTED", 9),
        request(ME, 10),
        request("tobi-s", 10, true),
        request(null, 10),
      ),
      ME,
    );
    assert.deepEqual(fields, {
      viewer: ME,
      reviewRequests: [{ login: ME, at: T(10) }],
      lastReview: { at: T(9), state: "CHANGES_REQUESTED" },
    });
  });

  it("reads a PR without a timeline as no requests and no review", () => {
    assert.deepEqual(reviewFields({}, null), { viewer: null, reviewRequests: [], lastReview: null });
  });
});

describe("reReviewTooltip", () => {
  it("says when it was re-requested, after what you did", () => {
    const words = (state) => reReviewTooltip({ requestedAt: T(10), lastReview: state }, "2h");
    assert.equal(words("CHANGES_REQUESTED"), "Re-requested 2h ago, after you requested changes");
    assert.equal(words("APPROVED"), "Re-requested 2h ago, after you approved");
    assert.equal(words("COMMENTED"), "Re-requested 2h ago, after you commented");
    assert.equal(words("DISMISSED"), "Re-requested 2h ago, after you reviewed");
    assert.equal(words("SOMETHING_NEW"), "Re-requested 2h ago, after you reviewed");
    assert.deepEqual(Object.keys(REVIEW_STATE_WORDS).sort(), [
      "APPROVED",
      "CHANGES_REQUESTED",
      "COMMENTED",
      "DISMISSED",
    ]);
  });
});
