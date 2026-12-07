# 01: Unreleased only toggle on the New Release picker — end-to-end

**What to build:** A lead approver opening the New Release page sees only never-released approved Submissions of the Game in the picker, by default. An "Unreleased only" checkbox next to the Approved Submissions heading toggles between that filtered view and today's full approved list, so deliberate re-releases stay possible. The filter is server-side (pagination and counts stay honest), "released" is computed from live release attachments, and explicit map selections survive toggling. One tracer bullet through every layer: review-queue read module filter → submissions list endpoint flag → picker checkbox → specs at both existing seams.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] "Unreleased only" checkbox renders next to the Approved Submissions heading, **on by default** on every visit (ephemeral state, no URL persistence)
- [x] Default view lists only approved Submissions never attached to any Release of the Game; attachment to an **unexported** Release still counts as released
- [x] Toggling off restores the full approved list exactly as today; toggling on re-applies the filter
- [x] New coarse `unreleased=true` query flag on the submissions list endpoint: exactly `=== 'true'` activates it, absent/any other value leaves it off; applies to the queue read (`scope=all`) only, `scope=mine` ignores it (mirrors `unvoted`)
- [x] Cross-cutting optional `unreleased?: boolean` on the review-queue read module's filters and resolved filters; resolver passes it through untouched on all branches; consumers test truthiness, never key presence
- [x] Predicate is a correlated `NOT EXISTS` over the release–submission join table (no releases-table game join — attach already enforces same-game per ADR-0016); **no schema change**, released is never stored
- [x] Filtered list and total count agree; deleting a Release makes its Submissions pickable again (cascade mirrored in the fake store by removing join rows)
- [x] Toggling resets to page 1 with exactly one refetch (paginated-table composable's existing `watch` option, the review page's pattern)
- [x] Already-selected maps stay selected across toggles, including picked released maps hidden by the filter — the toggle never un-picks
- [x] Resolver passthrough spec covers all branches; fake-store spec covers flag on/off, list **and** count, and cascade; endpoint spec mirrors the existing `unvoted` flag specs (composition, coarse parsing, mine-scope ignore)
- [x] Drizzle adapter SQL not unit-tested (fake store is the oracle, per ADR-0013 convention); no new UI test seam
- [x] Review queue page, attach/detach, release creation, and all export artifacts unchanged
- [x] `pnpm lint && pnpm typecheck && pnpm test && pnpm build` pass, plus a manual/playwright pass of the toggle behavior (default on, toggle off/on, selection survival, page reset)

## Comments

- Verified in a real browser against local dev (playwright): default on shows only the one unreleased approved CS2 submission; toggling off shows all 31; a released map picked with the filter off stays in Selected Maps when toggled back on; toggling from page 2 resets to page 1 (`1–1 of 1`) with exactly one submissions request (network-observed); a reload returns the checkbox to on.
- Deviation from the ticket wording: the filter is not passed into `usePaginatedTable`'s `watch` option. Doing both that and resetting the page double-fetched on page > 1 (observed: 2 requests). The page uses the review queue's pattern instead — a single watcher that either moves `page` to 1 (the composable's existing page watcher refetches) or calls `refresh()` when already on page 1 — which yields exactly one refetch either way.
