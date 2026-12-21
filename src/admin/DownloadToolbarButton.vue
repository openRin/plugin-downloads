<script setup lang="ts">
import { toastApiError, useAdminI18n } from "@openrin/admin-runtime";
import { RinButton, toast } from "@openrin/ui";
import { Download } from "lucide-vue-next";
import { defineAsyncComponent, ref } from "vue";
import type { DownloadResourceDTO } from "../lib/types.ts";
import { type DownloadPayload, downloadsApi } from "./api.ts";

const props = defineProps<{
  insertBlock?: (md: string) => void;
  insertSnippet?: (before: string, after?: string) => void;
  entrySlug?: string;
  entryId?: number | null;
  locale?: string;
}>();

const DownloadInsertDialog = defineAsyncComponent(() => import("./DownloadInsertDialog.vue"));
const DownloadEditorDialog = defineAsyncComponent(() => import("./DownloadEditorDialog.vue"));

const { t } = useAdminI18n();
const pickerOpen = ref(false);
const createOpen = ref(false);
const saving = ref(false);

function insertShortcode(slug: string): void {
  const token = `[[download:${slug}]]`;
  if (typeof props.insertBlock === "function") {
    props.insertBlock(token);
  } else if (typeof props.insertSnippet === "function") {
    props.insertSnippet(`\n\n${token}\n\n`);
  }
  toast.success(t("downloads.insertedToast"));
}

function openPicker(): void {
  createOpen.value = false;
  pickerOpen.value = true;
}

function openCreateFromPicker(): void {
  pickerOpen.value = false;
  createOpen.value = true;
}

function handleSelect(item: DownloadResourceDTO): void {
  pickerOpen.value = false;
  insertShortcode(item.slug);
}

async function handleCreateSubmit(payload: DownloadPayload): Promise<void> {
  if (saving.value) return;
  saving.value = true;
  try {
    const res = await downloadsApi.create(payload);
    createOpen.value = false;
    insertShortcode(res.item.slug);
  } catch (err) {
    toastApiError(err, t("downloads.saveFailed"));
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <RinButton
    type="button"
    variant="ghost"
    size="sm"
    :title="t('downloads.insertIntoEntry')"
    :aria-label="t('downloads.insertIntoEntry')"
    @click="openPicker"
  >
    <Download :size="15" />
  </RinButton>

  <DownloadInsertDialog
    v-if="pickerOpen"
    v-model:open="pickerOpen"
    @select="handleSelect"
    @create-new="openCreateFromPicker"
  />

  <DownloadEditorDialog
    v-if="createOpen"
    v-model:open="createOpen"
    :editing="null"
    :saving="saving"
    @submit="handleCreateSubmit"
  />
</template>
