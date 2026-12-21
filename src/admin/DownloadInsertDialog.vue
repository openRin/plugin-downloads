<script setup lang="ts">
import { toastApiError, useAdminI18n } from "@openrin/admin-runtime";
import { RinButton, RinColumn, RinDialog, RinInput, RinRow } from "@openrin/ui";
import { Plus } from "lucide-vue-next";
import { onBeforeUnmount, ref, watch } from "vue";
import type { DownloadResourceDTO } from "../lib/types.ts";
import { downloadsApi } from "./api.ts";

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  select: [item: DownloadResourceDTO];
  createNew: [];
}>();

const { t } = useAdminI18n();
const query = ref("");
const items = ref<DownloadResourceDTO[]>([]);
const loading = ref(false);
const hasLoaded = ref(false);
let searchTimer: ReturnType<typeof setTimeout> | null = null;
let requestSeq = 0;

async function fetchActive(): Promise<void> {
  requestSeq += 1;
  const seq = requestSeq;
  loading.value = true;
  try {
    const res = await downloadsApi.list({
      page: 1,
      pageSize: 20,
      status: "active",
      q: query.value,
    });
    if (seq !== requestSeq) return;
    items.value = res.items;
    hasLoaded.value = true;
  } catch (err) {
    if (seq !== requestSeq) return;
    toastApiError(err, t("downloads.loading"));
  } finally {
    if (seq === requestSeq) loading.value = false;
  }
}

function scheduleSearch(): void {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    void fetchActive();
  }, 180);
}

function handleCreateNew(): void {
  emit("update:open", false);
  emit("createNew");
}

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return;
    query.value = "";
    void fetchActive();
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer);
});
</script>

<template>
  <RinDialog
    :open="props.open"
    :title="t('downloads.insertDialogTitle')"
    @update:open="emit('update:open', $event)"
  >
    <RinColumn :gap="3">
      <RinRow :gap="2" align="center" wrap class="dl-picker-bar">
        <form class="dl-picker-search" @submit.prevent="fetchActive">
          <RinInput
            v-model="query"
            type="search"
            :placeholder="t('downloads.searchPlaceholder')"
            :aria-label="t('downloads.searchPlaceholder')"
            @update:model-value="scheduleSearch"
          />
        </form>
        <RinButton type="button" variant="secondary" size="sm" @click="handleCreateNew">
          <Plus :size="14" />
          <span>{{ t("downloads.newResource") }}</span>
        </RinButton>
      </RinRow>

      <div class="dl-picker-list">
        <p v-if="loading && !hasLoaded" class="dl-picker-state">
          {{ t("downloads.loading") }}
        </p>
        <p v-else-if="items.length === 0" class="dl-picker-state">
          {{ t("downloads.pickerEmpty") }}
        </p>
        <div v-else class="dl-picker-rows">
          <div v-for="item in items" :key="item.id" class="dl-picker-row">
            <div class="dl-picker-main">
              <div class="dl-picker-title-line">
                <span class="dl-picker-title">{{ item.title }}</span>
                <span v-if="item.version" class="dl-picker-version">{{ item.version }}</span>
              </div>
              <div class="dl-picker-meta">
                <span>{{ t("downloads.mirrorCount", { count: item.mirrors.length }) }}</span>
                <span aria-hidden="true">·</span>
                <code class="dl-picker-slug">{{ item.slug }}</code>
              </div>
            </div>
            <RinButton
              type="button"
              variant="secondary"
              size="sm"
              class="dl-picker-insert-btn"
              @click="emit('select', item)"
            >
              {{ t("downloads.insertAction") }}
            </RinButton>
          </div>
        </div>
      </div>

      <RinRow justify="end">
        <RinButton type="button" variant="ghost" size="sm" @click="emit('update:open', false)">
          {{ t("downloads.cancel") }}
        </RinButton>
      </RinRow>
    </RinColumn>
  </RinDialog>
</template>

<style scoped lang="less">
.dl-picker-bar {
  min-width: 0;
}

.dl-picker-search {
  flex: 1 1 12rem;
  min-width: 0;
}

.dl-picker-list {
  max-height: 22rem;
  overflow-y: auto;
  border: 1px solid var(--rin-border);
  border-radius: var(--rin-radius-sm, 0.5rem);
  background: var(--rin-surface);
}

.dl-picker-state {
  margin: 0;
  padding: 2rem 1rem;
  text-align: center;
  font-size: 0.8125rem;
  color: var(--rin-text-muted);
}

.dl-picker-rows {
  display: flex;
  flex-direction: column;
}

.dl-picker-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  min-width: 0;
  padding: 0.65rem 0.85rem;
  border-bottom: 1px solid var(--rin-border);
  background: var(--rin-surface);

  &:last-child {
    border-bottom: 0;
  }
}

.dl-picker-main {
  flex: 1 1 0%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}

.dl-picker-title-line {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.4rem;
  min-width: 0;
}

.dl-picker-title {
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--rin-text);
  overflow-wrap: anywhere;
}

.dl-picker-version {
  font-size: 0.75rem;
  color: var(--rin-text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dl-picker-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.75rem;
  color: var(--rin-text-muted);
  font-variant-numeric: tabular-nums;
}

.dl-picker-slug {
  font-family: var(--rin-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 0.72rem;
  overflow-wrap: anywhere;
}

.dl-picker-insert-btn {
  flex-shrink: 0;
}
</style>
