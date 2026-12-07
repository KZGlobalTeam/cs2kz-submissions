import { describe, expect, it } from 'vitest'

import { resolveFilters } from '~/server/services/review-queue/types'
import {
  createFakeReadDb,
  createFakeReadStore,
  deleteRelease,
  seedCourse,
  seedReleaseSubmission,
  seedSubmitter,
  seedSubmission,
  seedVote,
  type FakeCourseRow,
  type FakeReadDb,
  type FakeReleaseSubmissionRow,
  type FakeSubmissionRow,
  type FakeSubmitterRow,
  type FakeVoteRow,
} from './fake-review-read-store'

const OWNER = 'u-owner'
const OTHER_OWNER = 'u-other'
const VIEWER = 'u-viewer'
const OTHER_VIEWER = 'u-other-viewer'

function submission(
  id: string,
  overrides: Partial<FakeSubmissionRow> = {},
): FakeSubmissionRow {
  return {
    id,
    mapName: `Map ${id}`,
    workshopId: 42,
    workshopUrl: `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}`,
    status: 'pending',
    game: 'cs2',
    createdAt: new Date('2025-01-01T00:00:00.000Z'),
    approvedAt: null,
    createdByUserId: OWNER,
    ...overrides,
  }
}

function submitter(submissionId: string, displayName: string, steamId64: string): FakeSubmitterRow {
  return { submissionId, displayName, steamId64 }
}

function vote(submissionId: string, approverUserId: string, decision: 'yes' | 'no'): FakeVoteRow {
  return { id: `vote-${submissionId}-${approverUserId}`, submissionId, approverUserId, approvalDecision: decision }
}

function course(submissionId: string, id: string): FakeCourseRow {
  return { id, submissionId }
}

function releaseSubmission(
  releaseId: string,
  submissionId: string,
): FakeReleaseSubmissionRow {
  return { releaseId, submissionId }
}

function seededDb(): FakeReadDb {
  const db = createFakeReadDb()
  seedSubmission(db, submission('s1'))
  seedSubmission(db, submission('s2', { createdByUserId: OTHER_OWNER }))
  seedSubmission(db, submission('s3'))
  seedSubmission(db, submission('s4', { status: 'approved' }))
  return db
}

describe('fake review read store', () => {
  it('lists only the owner’s submissions for the owner filter', async () => {
    const store = createFakeReadStore(seededDb())

    const rows = await store.listSubmissionsPage(
      resolveFilters({ game: 'cs2', ownerId: OWNER }),
      { limit: 10, offset: 0, orderBy: 'createdAt' },
    )

    expect(rows.map((row) => row.id)).toEqual(['s1', 's3', 's4'])
  })

  it('combines the status filter with the owner filter', async () => {
    const store = createFakeReadStore(seededDb())

    const rows = await store.listSubmissionsPage(
      resolveFilters({ status: 'approved', game: 'cs2', ownerId: OWNER }),
      { limit: 10, offset: 0, orderBy: 'createdAt' },
    )

    expect(rows.map((row) => row.id)).toEqual(['s4'])
  })

  it('excludes a submission the viewer has voted on (unvoted = no vote row from that user)', async () => {
    const db = seededDb()
    seedVote(db, vote('s1', VIEWER, 'yes'))
    seedVote(db, vote('s1', OTHER_VIEWER, 'no'))
    seedVote(db, vote('s3', OTHER_VIEWER, 'yes'))
    const store = createFakeReadStore(db)

    const rows = await store.listSubmissionsPage(
      resolveFilters({ game: 'cs2', unvoted: { userId: VIEWER } }),
      { limit: 10, offset: 0, orderBy: 'createdAt' },
    )

    // s1 is out: VIEWER voted on it. s3 stays in: only OTHER_VIEWER voted.
    expect(rows.map((row) => row.id)).toEqual(['s2', 's3', 's4'])
  })

  it('combines the status filter with the unvoted filter', async () => {
    const db = seededDb()
    seedVote(db, vote('s4', VIEWER, 'yes'))
    const store = createFakeReadStore(db)

    const rows = await store.listSubmissionsPage(
      resolveFilters({ status: 'approved', game: 'cs2', unvoted: { userId: VIEWER } }),
      { limit: 10, offset: 0, orderBy: 'createdAt' },
    )

    expect(rows).toEqual([])
  })

  it('counts exactly the rows the list matched for the same resolved filters', async () => {
    const db = seededDb()
    seedVote(db, vote('s1', VIEWER, 'yes'))
    const store = createFakeReadStore(db)
    const filters = resolveFilters({ status: 'pending', game: 'cs2', unvoted: { userId: VIEWER } })

    const rows = await store.listSubmissionsPage(filters, { limit: 10, offset: 0, orderBy: 'createdAt' })
    const total = await store.countSubmissions(filters)

    expect(rows.map((row) => row.id)).toEqual(['s2', 's3'])
    expect(total).toBe(rows.length)
  })

  it('excludes released submissions under the unreleased filter, list and count agreeing', async () => {
    const db = seededDb()
    seedSubmission(db, submission('s5', { status: 'approved' }))
    // Attachment alone makes s4 released — the release need not be exported
    // (the read never looks at the releases table, so export state cannot
    // reach it).
    seedReleaseSubmission(db, releaseSubmission('r1', 's4'))
    const store = createFakeReadStore(db)
    const filters = resolveFilters({ status: 'approved', game: 'cs2', unreleased: true })

    const rows = await store.listSubmissionsPage(filters, { limit: 10, offset: 0, orderBy: 'approvedAt' })
    const total = await store.countSubmissions(filters)

    // s4 is out (attached); s5 is in (never attached). Pending s1-s3 never
    // match the approved status.
    expect(rows.map((row) => row.id)).toEqual(['s5'])
    expect(total).toBe(1)
  })

  it('includes attached submissions when the unreleased filter is off or absent', async () => {
    const db = seededDb()
    seedSubmission(db, submission('s5', { status: 'approved' }))
    seedReleaseSubmission(db, releaseSubmission('r1', 's4'))
    const store = createFakeReadStore(db)
    const bounds = { limit: 10, offset: 0, orderBy: 'createdAt' as const }

    const off = await store.listSubmissionsPage(
      resolveFilters({ status: 'approved', game: 'cs2', unreleased: false }),
      bounds,
    )
    const absent = await store.listSubmissionsPage(
      resolveFilters({ status: 'approved', game: 'cs2' }),
      bounds,
    )

    expect(off.map((row) => row.id)).toEqual(['s4', 's5'])
    expect(absent.map((row) => row.id)).toEqual(['s4', 's5'])
  })

  it('makes a release’s submissions pickable again once its join rows cascade away', async () => {
    const db = seededDb()
    seedReleaseSubmission(db, releaseSubmission('r1', 's4'))
    const store = createFakeReadStore(db)
    const filters = resolveFilters({ status: 'approved', game: 'cs2', unreleased: true })
    const bounds = { limit: 10, offset: 0, orderBy: 'approvedAt' as const }

    expect(await store.listSubmissionsPage(filters, bounds)).toEqual([])

    // Deleting the Release cascades its join rows away in the real database;
    // the fake mirrors that cascade directly.
    deleteRelease(db, 'r1')

    expect((await store.listSubmissionsPage(filters, bounds)).map((row) => row.id)).toEqual(['s4'])
    expect(await store.countSubmissions(filters)).toBe(1)
  })

  it('sorts before clipping, so bounds windows land on the ordered list', async () => {
    const db = createFakeReadDb()
    // Seeded oldest-first but listed newest-first: the window must be cut
    // from the ordered list, not from the seed order.
    seedSubmission(db, submission('s1', { createdAt: new Date('2025-01-01T00:00:00.000Z') }))
    seedSubmission(db, submission('s2', { createdAt: new Date('2025-02-01T00:00:00.000Z') }))
    seedSubmission(db, submission('s3', { createdAt: new Date('2025-03-01T00:00:00.000Z') }))
    seedSubmission(db, submission('s4', { createdAt: new Date('2025-04-01T00:00:00.000Z') }))
    seedSubmission(db, submission('s5', { createdAt: new Date('2025-05-01T00:00:00.000Z') }))
    const store = createFakeReadStore(db)

    const page = await store.listSubmissionsPage({ game: 'cs2' }, { limit: 2, offset: 1, orderBy: 'createdAt' })

    // Ordered desc by createdAt: s5, s4, s3, s2, s1 — offset 1, limit 2 → s4, s3.
    expect(page.map((row) => row.id)).toEqual(['s4', 's3'])
  })

  it('orders by createdAt descending when asked', async () => {
    const db = createFakeReadDb()
    seedSubmission(db, submission('older', { createdAt: new Date('2025-01-01T00:00:00.000Z') }))
    seedSubmission(db, submission('newer', { createdAt: new Date('2025-03-01T00:00:00.000Z') }))
    seedSubmission(db, submission('middle', { createdAt: new Date('2025-02-01T00:00:00.000Z') }))
    const store = createFakeReadStore(db)

    const rows = await store.listSubmissionsPage({ game: 'cs2' }, { limit: 10, offset: 0, orderBy: 'createdAt' })

    expect(rows.map((row) => row.id)).toEqual(['newer', 'middle', 'older'])
  })

  it('orders by approvedAt descending when asked, null approvedAt last', async () => {
    const db = createFakeReadDb()
    seedSubmission(db, submission('pending', { status: 'pending', approvedAt: null }))
    seedSubmission(db, submission('approved-1', {
      status: 'approved',
      approvedAt: new Date('2025-05-01T00:00:00.000Z'),
    }))
    seedSubmission(db, submission('approved-2', {
      status: 'approved',
      approvedAt: new Date('2025-06-01T00:00:00.000Z'),
    }))
    const store = createFakeReadStore(db)

    const rows = await store.listSubmissionsPage({ game: 'cs2' }, { limit: 10, offset: 0, orderBy: 'approvedAt' })

    expect(rows.map((row) => row.id)).toEqual(['approved-2', 'approved-1', 'pending'])
  })

  it('returns the projected page row shape (no owner column)', async () => {
    const store = createFakeReadStore(seededDb())

    const [row] = await store.listSubmissionsPage(
      resolveFilters({ game: 'cs2', ownerId: OWNER }),
      { limit: 1, offset: 0, orderBy: 'createdAt' },
    )

    expect(row).toEqual({
      id: 's1',
      mapName: 'Map s1',
      workshopId: 42,
      workshopUrl: 'https://steamcommunity.com/sharedfiles/filedetails/?id=s1',
      status: 'pending',
      createdAt: new Date('2025-01-01T00:00:00.000Z'),
      approvedAt: null,
    })
  })

  it('lists the submitter rows for the requested submissions only', async () => {
    const db = seededDb()
    seedSubmitter(db, submitter('s1', 'Submitter One', '76561198000000001'))
    seedSubmitter(db, submitter('s3', 'Submitter Three', '76561198000000003'))
    const store = createFakeReadStore(db)

    const rows = await store.listSubmitters(['s1', 's2'])

    expect(rows).toEqual([
      { submissionId: 's1', displayName: 'Submitter One', steamId64: '76561198000000001' },
    ])
  })

  it('groups vote counts by (submission, approval decision), omitting absent votes', async () => {
    const db = seededDb()
    seedVote(db, vote('s1', 'a1', 'yes'))
    seedVote(db, vote('s1', 'a2', 'yes'))
    seedVote(db, vote('s1', 'a3', 'no'))
    seedVote(db, vote('s2', 'a4', 'yes'))
    const store = createFakeReadStore(db)

    const rows = await store.countVotesByDecision(['s1', 's2', 's3'])

    expect(rows).toEqual([
      { submissionId: 's1', approvalDecision: 'yes', voteCount: 2 },
      { submissionId: 's1', approvalDecision: 'no', voteCount: 1 },
      { submissionId: 's2', approvalDecision: 'yes', voteCount: 1 },
    ])
  })

  it('lists only the given viewer’s own votes', async () => {
    const db = seededDb()
    seedVote(db, vote('s1', VIEWER, 'yes'))
    seedVote(db, vote('s1', OTHER_VIEWER, 'no'))
    seedVote(db, vote('s3', VIEWER, 'no'))
    const store = createFakeReadStore(db)

    const rows = await store.listMyVotes(['s1', 's2', 's3'], VIEWER)

    expect(rows).toEqual([
      { submissionId: 's1', approvalDecision: 'yes' },
      { submissionId: 's3', approvalDecision: 'no' },
    ])
  })

  it('counts courses per submission, omitting submissions without courses', async () => {
    const db = seededDb()
    seedCourse(db, course('s1', 'c1'))
    seedCourse(db, course('s1', 'c2'))
    seedCourse(db, course('s1', 'c3'))
    seedCourse(db, course('s2', 'c4'))
    const store = createFakeReadStore(db)

    const rows = await store.countCourses(['s1', 's3'])

    expect(rows).toEqual([
      { submissionId: 's1', courseCount: 3 },
    ])
  })

  it('returns empty lists for unknown ids', async () => {
    const store = createFakeReadStore(seededDb())

    expect(await store.listSubmitters(['nope'])).toEqual([])
    expect(await store.countVotesByDecision(['nope'])).toEqual([])
    expect(await store.listMyVotes(['nope'], VIEWER)).toEqual([])
    expect(await store.countCourses(['nope'])).toEqual([])
  })
})