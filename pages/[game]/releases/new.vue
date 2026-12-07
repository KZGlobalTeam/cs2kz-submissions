<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { ReviewSubmissionRow } from '~/server/services/review-queue/review-queue'
import type { PaginatedResult } from '~/shared/types/pagination'

import { apiGamePath, gamePath } from '~/shared/utils/games'

definePageMeta({
  middleware: ['auth', 'lead-approver'],
})

const toast = useToast()
const { game } = useGameRoute()

const name = shallowRef('')
const notes = shallowRef('')
const creating = shallowRef(false)

// Ephemeral picker state, on every visit: only never-released approved
// submissions show by default, so packaging new maps needs no clicks. The
// toggle is deliberately not persisted in the URL.
const unreleasedOnly = ref(true)

const { items, total, page, pageSize, status, refresh } = usePaginatedTable<ReviewSubmissionRow>(
  `approved-submissions-new-${game.value}`,
  ({ page, pageSize }) =>
    $fetch<PaginatedResult<ReviewSubmissionRow>>(apiGamePath(game.value, '/submissions'), {
      params: {
        scope: 'all',
        status: 'approved',
        unreleased: unreleasedOnly.value ? 'true' : undefined,
        page,
        pageSize,
      },
    }),
)

// Reset to the first page when the filter changes — exactly one refetch either
// way: the composable's page watcher refetches when the page actually moves,
// otherwise refresh explicitly (the review queue's filter pattern). Watching
// the filter through the composable as well would double-fetch on page > 1.
watch(unreleasedOnly, () => {
  if (page.value !== 1) {
    page.value = 1
  }
  else {
    void refresh()
  }
})

const selected = shallowRef<ReviewSubmissionRow[]>([])
const selectedIds = computed(() => new Set(selected.value.map((row) => row.id)))

const columns: TableColumn<ReviewSubmissionRow>[] = [
  { accessorKey: 'mapName', header: 'Map' },
  { id: 'actions', header: '' },
]

function addToRelease(submission: ReviewSubmissionRow) {
  if (selectedIds.value.has(submission.id)) {
    return
  }
  selected.value = [...selected.value, submission]
}

function removeFromRelease(submission: ReviewSubmissionRow) {
  selected.value = selected.value.filter((row) => row.id !== submission.id)
}

async function createRelease() {
  if (!name.value.trim()) {
    toast.add({ color: 'error', title: 'Release name is required' })
    return
  }
  creating.value = true
  try {
    await $fetch(apiGamePath(game.value, '/releases'), {
      method: 'POST',
      body: {
        name: name.value,
        notes: notes.value || null,
        submissionIds: selected.value.map((row) => row.id),
      },
    })
    toast.add({ color: 'success', title: 'Release created' })
    await navigateTo(gamePath(game.value, '/releases'))
  } finally {
    creating.value = false
  }
}
</script>

<template>
  <div class="grid gap-6">
    <h1 class="text-2xl font-semibold">New Release</h1>

    <UCard>
      <div class="grid gap-4">
        <UFormField label="Release title" required>
          <UInput v-model="name" placeholder="Release name" class="w-full" />
        </UFormField>
        <UFormField label="Notes">
          <UTextarea
            v-model="notes"
            :rows="3"
            placeholder="Notes"
            class="w-full"
          />
        </UFormField>
      </div>
    </UCard>

    <UCard>
      <div class="mb-4 flex items-center justify-between gap-4">
        <h2 class="text-lg font-semibold">Selected Maps</h2>
        <span class="text-sm text-muted">
          {{ selected.length }} map(s)
        </span>
      </div>

      <div
        v-if="selected.length"
        class="mb-4 flex flex-wrap gap-2"
      >
        <div
          v-for="submission in selected"
          :key="submission.id"
          class="flex items-center gap-1 rounded-md bg-elevated px-2 py-1 text-sm"
        >
          <span>{{ submission.mapName }}</span>
          <UButton
            icon="i-lucide-x"
            size="xs"
            color="neutral"
            variant="ghost"
            :aria-label="`Remove ${submission.mapName}`"
            @click="removeFromRelease(submission)"
          />
        </div>
      </div>
      <p v-else class="mb-4 text-sm text-muted">
        No maps added yet. Pick from the approved submissions below.
      </p>

      <div class="mb-3 flex items-center justify-between gap-4">
        <h2 class="text-lg font-semibold">
          Approved Submissions
        </h2>
        <UCheckbox
          v-model="unreleasedOnly"
          label="Unreleased only"
        />
      </div>
      <UTable
        :data="items"
        :columns="columns"
        :loading="status === 'pending'"
      >
        <template #actions-cell="{ row }">
          <div class="flex justify-end">
            <UButton
              v-if="selectedIds.has(row.original.id)"
              variant="soft"
              color="neutral"
              label="Added"
              icon="i-lucide-check"
              disabled
            />
            <UButton
              v-else
              variant="outline"
              label="Add to release"
              icon="i-lucide-plus"
              @click="addToRelease(row.original)"
            />
          </div>
        </template>
      </UTable>

      <CommonTablePagination
        :page="page"
        :page-size="pageSize"
        :total="total"
        @update:page="page = $event"
        @update:page-size="pageSize = $event"
      />

      <div class="mt-4 flex justify-end gap-2">
        <UButton
          label="Cancel"
          variant="outline"
          color="neutral"
          @click="navigateTo(gamePath(game, '/releases'))"
        />
        <UButton
          label="Create Release"
          :loading="creating"
          @click="createRelease"
        />
      </div>
    </UCard>
  </div>
</template>

