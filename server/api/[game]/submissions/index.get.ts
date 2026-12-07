import {
  createError,
  defineEventHandler,
  defineLazyEventHandler,
  getQuery,
  type H3Event,
} from 'h3'
import { z } from 'zod'

import { createDrizzleReviewReadStore } from '~/server/services/review-queue/drizzle-store'
import {
  createReviewQueueRead,
  type OwnSubmissionRow,
  type ReviewQueueRead,
  type ReviewSubmissionRow,
} from '~/server/services/review-queue/review-queue'
import type { PageBounds } from '~/server/services/review-queue/types'
import { parsePagination } from '~/server/utils/pagination'
import { requireApprover, requireAuth } from '~/server/utils/permissions'
import { requireRouteGame } from '~/server/utils/route-game'
import type { PaginatedResult } from '~/shared/types/pagination'
import type { SessionUser } from '~/shared/types/submission'

const statusSchema = z.enum(['approved', 'rejected', 'pending'])
const scopeSchema = z.enum(['mine', 'all'])

/** The submissions list endpoint's dependencies, injected so the parameter
 *  validation and the scope routing can be spec'd against fakes (the same
 *  deps-object style as the review-write and release-contents services): the
 *  bound review-queue read module plus the two auth gates. */
export interface SubmissionsIndexDeps {
  read: ReviewQueueRead
  requireAuth: (event: H3Event) => Promise<SessionUser>
  requireApprover: (event: H3Event) => Promise<SessionUser>
}

/** The submissions list endpoint as a thin adapter: the game segment is
 *  validated up front (400 on an unknown/malformed game, before auth or
 *  reads), `status`/`scope` are zod-validated (400 on invalid, `undefined`
 *  when absent — a typoed filter can never silently degrade to "show
 *  everything" as it did before), `unvoted` and `unreleased` stay coarse
 *  `=== 'true'` flags, `parsePagination` is untouched, and each scope
 *  delegates to exactly one method of the read module with the composed
 *  filters (always carrying the game) and bounds. The picker-only
 *  `unreleased` flag applies to the queue read alone — the mine scope ignores
 *  it exactly as it ignores `unvoted`. No SQL or aggregation lives here. */
export function createSubmissionsIndexHandler(deps: SubmissionsIndexDeps) {
  return defineEventHandler(async (event) => {
    const game = requireRouteGame(event)
    const query = getQuery(event)

    const statusParsed =
      query.status === undefined ? undefined : statusSchema.safeParse(query.status)
    if (statusParsed && !statusParsed.success) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Invalid status filter',
      })
    }
    const status = statusParsed?.data

    const scopeParsed =
      query.scope === undefined ? undefined : scopeSchema.safeParse(query.scope)
    if (scopeParsed && !scopeParsed.success) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Invalid scope',
      })
    }
    const scope = scopeParsed?.data ?? 'mine'

    const unvoted = query.unvoted === 'true'
    const unreleased = query.unreleased === 'true'

    const { page, pageSize, limit, offset } = parsePagination(event)
    const bounds: PageBounds = { limit, offset }

    if (scope === 'all') {
      // Gated: only approvers (lead implies approver) see the full review queue.
      const user = await deps.requireApprover(event)

      // The approver is the queue-read identity: `viewerId` always (so myVote
      // reports on every queue read exactly as today) and, when the Unvoted
      // filter is on, the conditional spread adds the unvoted user — never
      // `unvoted: undefined`, the key's presence is what activates the
      // Unvoted branch of the filters value. The cross-cutting `unreleased`
      // flag is spread in the same way so an off flag leaves no key at all
      // (consumers test truthiness, never presence).
      const { items, total } = await deps.read.getQueuePage(
        {
          status,
          game,
          viewerId: user.id,
          ...(unvoted ? { unvoted: { userId: user.id } } : {}),
          ...(unreleased ? { unreleased: true } : {}),
        },
        bounds,
      )
      return { items, total, page, pageSize } satisfies PaginatedResult<ReviewSubmissionRow>
    }

    const user = await deps.requireAuth(event)
    const { items, total } = await deps.read.getMinePage(
      { status, game, ownerId: user.id },
      bounds,
    )
    return { items, total, page, pageSize } satisfies PaginatedResult<OwnSubmissionRow>
  })
}

/** Production wiring, resolved lazily on the first request (never at module
 *  import — the Drizzle adapter needs the runtime config, and the specs import
 *  this file to exercise the factory against fakes): the Drizzle adapter
 *  bound to the HTTP database plus the real auth gates. */
export default defineLazyEventHandler(() =>
  createSubmissionsIndexHandler({
    read: createReviewQueueRead(createDrizzleReviewReadStore()),
    requireAuth,
    requireApprover,
  }),
)