<script setup lang="ts">
import { useAdminI18n } from "@openrin/admin-runtime";
import {
  RinButton,
  RinColumn,
  RinDialog,
  RinGrid,
  RinInput,
  RinRow,
  RinSelect,
  RinTextarea,
} from "@openrin/ui";
import { computed, ref, watch } from "vue";
import {
  type DownloadMirror,
  type DownloadResourceDTO,
  type DownloadStatus,
  isValidHttpUrl,
  MAX_MIRRORS,
} from "../lib/types.ts";
import type { DownloadPayload } from "./api.ts";
import MirrorListEditor from "./MirrorListEditor.vue";

const props = defineProps<{
  open: boolean;
  editing: DownloadResourceDTO | null;
  saving: boolean;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  submit: [payload: DownloadPayload];
}>();

const { t } = useAdminI18n();

const title = ref("");
const slug = ref("");
const entrySlug = ref("");
const version = ref("");
const fileSize = ref("");
const license = ref("");
const extractCode = ref("");
const note = ref("");
const status = ref<DownloadStatus>("active");
const sortOrder = ref("0");
const mirrors = ref<DownloadMirror[]>([{ label: "", url: "" }]);

const isEdit = computed(() => props.editing !== null);
const dialogTitle = computed(() =>
  isEdit.value ? t("downloads.editResource") : t("downloads.newResource"),
);

const statusOptions = computed(() => [
  { value: "active", label: t("downloads.statusActive") },
  { value: "hidden", label: t("downloads.statusHidden") },
]);

const hasInvalidMirrorUrl = computed(() =>
  mirrors.value.some((m) => m.url.trim().length > 0 && !isValidHttpUrl(m.url)),
);

const validMirrors = computed(() =>
  mirrors.value
    .map((m) => {
      const entry: DownloadMirror = {
        label: m.label.trim(),
        url: m.url.trim(),
      };
      const code = m.extractCode?.trim();
      if (code) entry.extractCode = code;
      if (m.provider) entry.provider = m.provider;
      return entry;
    })
    .filter((m) => m.label.length > 0 && isValidHttpUrl(m.url)),
);

const hasLegacyExtractCode = computed(() => Boolean(props.editing?.extractCode?.trim()));

const canSubmit = computed(
  () =>
    !props.saving &&
    title.value.trim().length > 0 &&
    !hasInvalidMirrorUrl.value &&
    validMirrors.value.length >= 1 &&
    validMirrors.value.length <= MAX_MIRRORS,
);

watch(
  () => [props.open, props.editing] as const,
  ([isOpen, editing]) => {
    if (!isOpen) return;
    title.value = editing?.title ?? "";
    slug.value = editing?.slug ?? "";
    entrySlug.value = editing?.entrySlug ?? "";
    version.value = editing?.version ?? "";
    fileSize.value = editing?.fileSize ?? "";
    license.value = editing?.license ?? "";
    extractCode.value = editing?.extractCode ?? "";
    note.value = editing?.note ?? "";
    status.value = editing?.status ?? "active";
    sortOrder.value = String(editing?.sortOrder ?? 0);
    mirrors.value =
      editing && editing.mirrors.length > 0
        ? editing.mirrors.map((m) => ({
            label: m.label,
            url: m.url,
            extractCode: m.extractCode ?? "",
            provider: m.provider ?? undefined,
          }))
        : [{ label: "", url: "", extractCode: "" }];
  },
  { immediate: true },
);

function handleStatusSelect(val: string | number): void {
  if (val === "active" || val === "hidden") status.value = val;
}

function handleSubmit(): void {
  if (!canSubmit.value) return;
  const parsedSort = Number.parseInt(sortOrder.value.trim(), 10);
  emit("submit", {
    title: title.value.trim(),
    slug: slug.value.trim() || undefined,
    entrySlug: entrySlug.value.trim() || null,
    version: version.value.trim() || null,
    fileSize: fileSize.value.trim() || null,
    license: license.value.trim() || null,
    extractCode: extractCode.value.trim() || null,
    note: note.value.trim() || null,
    mirrors: validMirrors.value,
    status: status.value,
    sortOrder: Number.isFinite(parsedSort) ? parsedSort : 0,
  });
}
</script>

<template>
  <RinDialog
    :open="props.open"
    :title="dialogTitle"
    @update:open="emit('update:open', $event)"
  >
    <form @submit.prevent="handleSubmit">
      <RinColumn :gap="3">
        <RinInput
          v-model="title"
          :label="t('downloads.titleLabel')"
          :placeholder="t('downloads.titlePlaceholder')"
          required
        />

        <RinGrid :cols="2" :gap="2">
          <RinInput
            v-model="version"
            :label="t('downloads.versionLabel')"
            :placeholder="t('downloads.versionPlaceholder')"
          />
          <RinInput
            v-model="fileSize"
            :label="t('downloads.fileSizeLabel')"
            :placeholder="t('downloads.fileSizePlaceholder')"
          />
        </RinGrid>

        <RinInput
          v-model="license"
          :label="t('downloads.licenseLabel')"
          :placeholder="t('downloads.licensePlaceholder')"
        />

        <MirrorListEditor v-model="mirrors" :invalid="hasInvalidMirrorUrl" />

        <details class="dl-legacy-details" :open="hasLegacyExtractCode">
          <summary class="dl-legacy-summary">
            {{ t("downloads.legacyExtractCodeToggle") }}
          </summary>
          <RinColumn :gap="2" class="dl-legacy-body">
            <p class="dl-legacy-hint">{{ t("downloads.legacyExtractCodeHint") }}</p>
            <RinInput
              v-model="extractCode"
              :label="t('downloads.extractCodeLabel')"
              :placeholder="t('downloads.extractCodePlaceholder')"
            />
          </RinColumn>
        </details>

        <RinTextarea
          v-model="note"
          :label="t('downloads.noteLabel')"
          :placeholder="t('downloads.notePlaceholder')"
          :rows="2"
        />

        <RinGrid :cols="2" :gap="2">
          <RinInput
            v-model="entrySlug"
            :label="t('downloads.entrySlugLabel')"
            :placeholder="t('downloads.entrySlugPlaceholder')"
          />
          <RinInput
            v-model="slug"
            :label="t('downloads.slugLabel')"
            :placeholder="t('downloads.slugPlaceholder')"
          />
        </RinGrid>

        <RinGrid :cols="2" :gap="2">
          <RinSelect
            :model-value="status"
            :label="t('downloads.statusLabel')"
            :options="statusOptions"
            @update:model-value="handleStatusSelect"
          />
          <RinInput
            v-model="sortOrder"
            type="number"
            :label="t('downloads.sortOrderLabel')"
          />
        </RinGrid>

        <RinRow justify="end" :gap="2">
          <RinButton type="button" variant="secondary" @click="emit('update:open', false)">
            {{ t("downloads.cancel") }}
          </RinButton>
          <RinButton type="submit" variant="primary" :loading="props.saving" :disabled="!canSubmit">
            {{ t("downloads.save") }}
          </RinButton>
        </RinRow>
      </RinColumn>
    </form>
  </RinDialog>
</template>

<style scoped lang="less">
.dl-legacy-details {
  border: 1px solid var(--rin-border);
  border-radius: var(--rin-radius-sm, 0.5rem);
  background: var(--rin-surface);
  padding: 0.45rem 0.7rem;
}

.dl-legacy-summary {
  cursor: pointer;
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--rin-text-muted);
  user-select: none;
}

.dl-legacy-body {
  padding-top: 0.55rem;
}

.dl-legacy-hint {
  margin: 0;
  font-size: 0.75rem;
  line-height: 1.45;
  color: var(--rin-text-muted);
}
</style>
