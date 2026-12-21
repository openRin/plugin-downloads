<script setup lang="ts">
import { useTopbarPublicLink } from "@openrin/admin-runtime";
import { AdminListState, AdminPagination } from "@openrin/admin-ui";
import { RinButton, RinColumn, RinInput, RinRow, RinSelect } from "@openrin/ui";
import { Plus, Settings2 } from "lucide-vue-next";
import { computed, defineAsyncComponent } from "vue";
import DownloadRow from "./DownloadRow.vue";
import { useDownloadsAdmin } from "./use-downloads.ts";

const DownloadEditorDialog = defineAsyncComponent(() => import("./DownloadEditorDialog.vue"));
const DownloadSettingsDialog = defineAsyncComponent(() => import("./DownloadSettingsDialog.vue"));

const {
  t,
  items,
  total,
  page,
  pageSize,
  query,
  statusFilter,
  loading,
  hasLoaded,
  busyIds,
  dialogOpen,
  editingItem,
  saving,
  settings,
  settingsOpen,
  savingSettings,
  handleSearch,
  handleStatusChange,
  goToPage,
  openCreate,
  openEdit,
  saveItem,
  toggleStatus,
  removeItem,
  openSettings,
  saveSettings,
} = useDownloadsAdmin();

const statusOptions = computed(() => [
  { value: "", label: t("downloads.statusAll") },
  { value: "active", label: t("downloads.statusActive") },
  { value: "hidden", label: t("downloads.statusHidden") },
]);

useTopbarPublicLink(() =>
  settings.value.showPublicPage
    ? {
        href: "/downloads",
        label: t("downloads.visitPage"),
        title: t("downloads.visitPage"),
        icon: "external-link",
      }
    : null,
);
</script>

<template>
  <RinColumn :gap="4">
    <RinRow :gap="3" align="center" justify="between" wrap>
      <RinRow :gap="2" align="center" wrap class="dl-filters">
        <form class="dl-search-form" @submit.prevent="handleSearch">
          <RinInput
            v-model="query"
            type="search"
            :placeholder="t('downloads.searchPlaceholder')"
            :aria-label="t('downloads.searchPlaceholder')"
            @update:model-value="handleSearch"
          />
        </form>
        <div class="dl-status-select">
          <RinSelect
            :model-value="statusFilter"
            :options="statusOptions"
            @update:model-value="handleStatusChange"
          />
        </div>
      </RinRow>

      <RinRow :gap="2" align="center" class="dl-toolbar-actions">
        <RinButton variant="secondary" size="sm" @click="openSettings">
          <Settings2 :size="14" />
          <span>{{ t("downloads.settingsButton") }}</span>
        </RinButton>
        <RinButton variant="primary" size="sm" @click="openCreate">
          <Plus :size="14" />
          <span>{{ t("downloads.newResource") }}</span>
        </RinButton>
      </RinRow>
    </RinRow>

    <AdminListState
      :loading="loading"
      :has-loaded="hasLoaded"
      :empty="items.length === 0"
      :loading-text="t('downloads.loading')"
      :empty-title="t('downloads.emptyTitle')"
      :empty-description="t('downloads.emptyDesc')"
      layout="list-card"
    >
      <DownloadRow
        v-for="item in items"
        :key="item.id"
        :item="item"
        :busy="busyIds.has(item.id)"
        @toggle-status="toggleStatus"
        @edit="openEdit"
        @delete="removeItem"
      />
    </AdminListState>

    <AdminPagination
      :page="page"
      :page-size="pageSize"
      :total="total"
      :loading="loading"
      @change="goToPage"
    />

    <DownloadEditorDialog
      v-if="dialogOpen"
      v-model:open="dialogOpen"
      :editing="editingItem"
      :saving="saving"
      @submit="saveItem"
    />

    <DownloadSettingsDialog
      v-if="settingsOpen"
      v-model:open="settingsOpen"
      :settings="settings"
      :saving="savingSettings"
      @submit="saveSettings"
    />
  </RinColumn>
</template>

<style scoped lang="less">
.dl-filters {
  flex: 1 1 18rem;
  min-width: 0;
}

.dl-search-form {
  flex: 1 1 13rem;
  max-width: 18rem;
  min-width: 0;
}

.dl-status-select {
  width: 9.5rem;
  flex-shrink: 0;
}

.dl-toolbar-actions {
  flex-shrink: 0;
}
</style>
