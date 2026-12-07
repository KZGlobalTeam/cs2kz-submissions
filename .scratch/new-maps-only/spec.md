# Unreleased only: exclude already-released submissions from the release picker

**Status:** ready-for-agent

## Problem Statement

The New Release page lists **all** approved Submissions of the Game as pickable maps. A Submission that already shipped in a previous Release stays in the picker forever, so the lead approver must remember — or cross-check the release list — which maps are new. There is no way to see only the approved Submissions that have never been attached to a Release, which makes packaging a release of genuinely new maps error-prone and tedious.

## Solution

An **Unreleased only** toggle on the New Release page, **on by default**, that hides Released submissions — approved Submissions already attached to at least one Release of the Game. The picker therefore shows only never-released approved Submissions by default; toggling off restores today's full list so deliberate re-releases remain possible.

The filter is server-side so pagination stays honest: a new coarse `unreleased=true` query flag on the submissions list endpoint, threaded through the review-queue read module as a cross-cutting filter, implemented as a correlated `NOT EXISTS` over the release–submission join table — the exact shape of the existing Unvoted filter (ADR-0013). "Released" is always computed from live attachments, never stored: attaching a Submission to any Release (exported or not) makes it released, and deleting a Release cascades its join rows away, making its Submissions pickable again. No schema change.

The label is "Unreleased only" rather than "New maps only" because the glossary reserves **Map** for a Submission already included in a Release; the picker lists approved Submissions, and the flag, the label, and the new **Released submission** glossary entry all speak the same language.

## User Stories

1. As a lead approver creating a release, I want the picker to show only never-released approved Submissions by default, so that I pick from genuinely new maps without cross-checking the release list.
2. As a lead approver, I want an "Unreleased only" checkbox next to the Approved Submissions heading, so that the filter is discoverable where I pick maps.
3. As a lead approver, I want the toggle on by default every time I visit the New Release page, so that the common case (packaging new maps) needs zero clicks.
4. As a lead approver, I want to toggle the filter off, so that I can deliberately re-release a map that shipped before.
5. As a lead approver, I want toggling off to restore the full approved list exactly as it looks today, so that nothing about the old workflow is lost.
6. As a lead approver, I want a Submission attached to any Release of the Game to count as released even if that Release was never exported, so that attaching — the deliberate act of claiming a map — is what hides it.
7. As a lead approver who deleted a Release, I want its Submissions to become pickable again under the default filter, so that maps from a release that never shipped are treated as new.
8. As a lead approver, I want the filter applied server-side, so that page sizes and total counts reflect only matching Submissions and pagination never shows phantom pages.
9. As a lead approver, I want the result count to agree with the filtered list, so that I can trust how many unreleased Submissions remain.
10. As a lead approver, I want toggling to reset me to page 1, so that I never land on an out-of-range page after the result set shrinks.
11. As a lead approver, I want toggling to trigger exactly one refetch, so that the picker doesn't flicker or double-load.
12. As a lead approver, I want maps I already selected to stay selected when I toggle the filter, so that a view filter never silently discards my explicit picks.
13. As a lead approver who picked a released map with the filter off, I want that pick to survive toggling back on even though the map disappears from the picker list, so that my release-in-progress ships exactly what I chose.
14. As a lead approver, I want the toggle state to be ephemeral (no URL persistence), so that the New Release page always opens in the default new-maps view and shared links don't carry picker state.
15. As a lead approver working in CS:GO, I want the filter scoped to my Game like the rest of the picker, so that CS2 releases never affect which CS:GO Submissions appear.
16. As a lead approver, I want a Submission attached only to Releases of its own Game to be the only kind that exists, so that "released" is unambiguous without cross-game bookkeeping.
17. As an approver using the review queue, I want the queue unchanged (no new checkbox, no behavior change), so that my review workflow is untouched by a picker feature.
18. As an approver reading my own submissions (`scope=mine`), I want the flag ignored, so that my dashboard always shows all my Submissions regardless of release attachment.
19. As a lead approver on the release detail page, I want attach/detach to work exactly as before, so that a released map can still be attached deliberately outside the picker.
20. As a lead approver, I want release creation, export, image pack, and Discord announcement to behave identically, so that the filter changes what I see while picking, never what a release contains or ships.
21. As a mapper or submitter, I want no change to how my Submissions are reviewed or displayed to me, so that a reviewer-side picker feature is invisible to me.
22. As an API consumer, I want `unreleased=true` to compose with the existing status and pagination params, so that the picker read is one ordinary queue read with one extra filter.
23. As an API consumer, I want any value other than exactly `true` (including absent) to leave the filter off, so that the flag follows the same coarse convention as `unvoted`.
24. As a future maintainer, I want "Released submission" defined in the domain glossary, so that the concept has one canonical name and the UI label, API flag, and docs agree.

## Implementation Decisions

- **Flag shape:** `unreleased` is a coarse `=== 'true'` query flag exactly like `unvoted` — no zod enum; absent or any other value leaves the filter off. It applies to the queue read (`scope=all`) only; `scope=mine` ignores it (same treatment as `unvoted`).
- **Filter type:** cross-cutting optional `unreleased?: boolean` on the review-queue read module's filters union (valid on every branch, like `status`) and on its resolved-filters shape; the resolver passes it through untouched on all branches. Consumers test truthiness, never key presence.
- **Predicate:** a correlated `NOT EXISTS` over the release–submission join table matching on submission id. No join to the releases table for a game match: attach enforces same-game (ADR-0016 — the attach service rejects cross-game with a 400), and the read is already game-scoped, so a Submission can only ever be attached to Releases of its own Game.
- **Live computation, no schema change:** the join table already records attachment, and its cascade-on-delete foreign keys mean deleting a Release makes its Submissions unreleased again. "Released" is never stored; the toggle needs no extra state.
- **UI:** a `UCheckbox` labelled "Unreleased only" next to the Approved Submissions heading (mirrors the review queue's "Unvoted only" checkbox), default **on**. Toggling resets to page 1 with exactly one refetch, using the paginated-table composable's existing `watch` option (the review page's pattern). Already-selected maps stay selected across toggles — the toggle filters the picker, it never un-picks an explicit choice.
- **No URL state** on the New Release page (unlike the review queue): the toggle is ephemeral picker state, default on per visit.
- **Terminology:** **Released submission** is defined in the root glossary (Releases section): an approved Submission attached to at least one Release of its Game, exported or not, computed from live attachments. The label "Unreleased only" was chosen over "New maps only" because the glossary reserves **Map** for Submissions already included in a Release.
- **Modules touched:** the review-queue read module (types, resolver, Drizzle adapter, fake store), the submissions list endpoint, and the New Release page. Nothing else.

## Testing Decisions

- **What makes a good test here:** external behavior only — what the read returns (list and count together) for a given filter state, and what the endpoint composes from query params. No assertions on SQL text, internal call shapes, or component internals.
- **Seams (zero new seams, per ADR-0013 prior art):**
  - **Endpoint seam (highest):** the submissions list handler spec gains `unreleased` cases mirroring the existing `unvoted` specs — `unreleased=true` composes into the queue read; `false`/absent leaves it off; `scope=mine` ignores it.
  - **Module seam (the oracle):** the resolver spec asserts passthrough on all branches (owner, unvoted, bare queue); the fake-store spec asserts released Submissions are excluded from **list and count** when the flag is on, included when off, and that cascade semantics are mirrored by removing join rows in the fake.
- **The Drizzle adapter's SQL is not unit-tested**, matching the review-queue convention: the fake store is the oracle, and both build their predicate from the same resolved filters, so list and count can never disagree.
- **No automated UI test seam:** the repo has no page/component test precedent (client tests cover composables only). The checkbox behavior is verified via the standard suite plus a manual/playwright pass — no new component-test harness.
- **Verification per convention:** `pnpm lint && pnpm typecheck && pnpm test && pnpm build`.

## Out of Scope

- The review queue page UI: the API flag exists but gets no checkbox there.
- Release creation, attach/detach, and the release detail page: a released map can still be attached deliberately; nothing about what *may* be attached changes.
- The release-contents module and all export artifacts (release export, image pack, Discord announcement).
- URL persistence of the toggle and any cross-visit memory of picker state.
- Any stored "released" flag or schema migration.

## Further Notes

- Published as a **single vertical ticket** (`issues/01-unreleased-only-toggle.md`): the whole feature as one tracer bullet, sized for one fresh context window. The originally planned 3-way split (module → endpoint → UI) was dropped as horizontal — its intermediate tickets delivered nothing demoable on their own.
- The feature directory keeps its original slug `new-maps-only` for history; the feature's canonical name is "Unreleased only".
- All decisions were settled in a grilling session: released = any attachment (exported or not), default on, selections survive toggles, label "Unreleased only", picker-only scope. No ADR warranted — the decision is cheap to reverse and unsurprising in context.
