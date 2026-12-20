<script setup lang="ts">
import { useAdminI18n } from "@openrin/admin-runtime";
import { RinButton, RinColumn, RinInput, RinRow, RinSelect } from "@openrin/ui";
import { ArrowDown, ArrowUp, Cloud, Download, Plus, Trash2 } from "lucide-vue-next";
import { computed } from "vue";
import {
  detectDownloadProvider,
  DOWNLOAD_PROVIDERS,
  type DownloadProvider,
  getProviderDefaultLabel,
  getProviderMeta,
  isDownloadProvider,
  resolveMirrorProvider,
} from "../lib/providers.ts";
import { type DownloadMirror, MAX_MIRRORS } from "../lib/types.ts";

const props = defineProps<{
  modelValue: DownloadMirror[];
  invalid: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: DownloadMirror[]];
}>();

const { locale, t } = useAdminI18n();

const providerOptions = computed(() => [
  { value: "auto", label: t("downloads.mirrorProviderAuto") },
  ...DOWNLOAD_PROVIDERS.map((id) => ({
    value: id,
    label: getProviderDefaultLabel(id, locale.value),
  })),
]);

function addMirror(): void {
  if (props.modelValue.length >= MAX_MIRRORS) return;
  emit("update:modelValue", [...props.modelValue, { label: "", url: "", extractCode: "" }]);
}

function removeMirror(idx: number): void {
  if (props.modelValue.length <= 1) return;
  emit(
    "update:modelValue",
    props.modelValue.filter((_, i) => i !== idx),
  );
}

function moveMirror(idx: number, delta: -1 | 1): void {
  const target = idx + delta;
  if (target < 0 || target >= props.modelValue.length) return;
  const next = [...props.modelValue];
  const current = next[idx];
  const swap = next[target];
  if (!current || !swap) return;
  next[idx] = swap;
  next[target] = current;
  emit("update:modelValue", next);
}

function updateUrl(idx: number, value: string): void {
  const next = [...props.modelValue];
  const target = next[idx];
  if (!target) return;
  const updated: DownloadMirror = { ...target, url: value };
  if (!target.label.trim()) {
    const detected = target.provider && isDownloadProvider(target.provider)
      ? target.provider
      : detectDownloadProvider(value);
    if (detected !== "direct" && detected !== "other") {
      updated.label = getProviderDefaultLabel(detected, locale.value);
    }
  }
  next[idx] = updated;
  emit("update:modelValue", next);
}

function updateTextField(idx: number, field: "label" | "extractCode", value: string): void {
  const next = [...props.modelValue];
  const target = next[idx];
  if (!target) return;
  next[idx] = { ...target, [field]: value };
  emit("update:modelValue", next);
}

function updateProvider(idx: number, value: string | number): void {
  const next = [...props.modelValue];
  const target = next[idx];
  if (!target) return;
  const provider: DownloadProvider | undefined =
    value === "auto" ? undefined : isDownloadProvider(value) ? value : undefined;
  next[idx] = { ...target, provider };
  emit("update:modelValue", next);
}

function getPreviewMeta(mirror: DownloadMirror) {
  return getProviderMeta(resolveMirrorProvider(mirror));
}

function getBadgeSizeClass(monogram: string | null): string {
  if (!monogram) return "";
  if (monogram.length >= 3) return "is-xs";
  if (monogram.length === 2) return "is-sm";
  return "";
}
</script>

<template>
  <RinColumn :gap="2">
    <RinRow align="center" justify="between">
      <span class="dl-mirror-heading">{{ t("downloads.mirrorsLabel") }}</span>
      <RinButton
        type="button"
        variant="ghost"
        size="sm"
        :disabled="props.modelValue.length >= MAX_MIRRORS"
        @click="addMirror"
      >
        <Plus :size="14" />
        <span>{{ t("downloads.addMirror") }}</span>
      </RinButton>
    </RinRow>

    <div
      v-for="(mirror, idx) in props.modelValue"
      :key="`mirror-${idx}`"
      class="dl-mirror-item"
    >
      <div class="dl-mirror-top">
        <span
          class="dl-mirror-badge"
          :class="getBadgeSizeClass(getPreviewMeta(mirror).monogram)"
          :data-provider="getPreviewMeta(mirror).id"
          :style="{ '--dl-brand': getPreviewMeta(mirror).brandColor }"
          :title="getProviderDefaultLabel(getPreviewMeta(mirror).id, locale)"
          aria-hidden="true"
        >
          <Cloud v-if="getPreviewMeta(mirror).icon === 'cloud'" :size="14" />
          <Download v-else-if="getPreviewMeta(mirror).icon === 'download'" :size="14" />
          <template v-else>{{ getPreviewMeta(mirror).monogram }}</template>
        </span>

        <div class="dl-mirror-url">
          <RinInput
            :model-value="mirror.url"
            :placeholder="t('downloads.mirrorUrlPlaceholder')"
            @update:model-value="updateUrl(idx, $event)"
          />
        </div>

        <div class="dl-mirror-actions">
          <RinButton
            type="button"
            variant="ghost"
            size="sm"
            :disabled="idx === 0"
            :title="t('downloads.moveMirrorUp')"
            :aria-label="t('downloads.moveMirrorUp')"
            @click="moveMirror(idx, -1)"
          >
            <ArrowUp :size="14" />
          </RinButton>
          <RinButton
            type="button"
            variant="ghost"
            size="sm"
            :disabled="idx === props.modelValue.length - 1"
            :title="t('downloads.moveMirrorDown')"
            :aria-label="t('downloads.moveMirrorDown')"
            @click="moveMirror(idx, 1)"
          >
            <ArrowDown :size="14" />
          </RinButton>
          <RinButton
            type="button"
            variant="ghost"
            size="sm"
            :disabled="props.modelValue.length <= 1"
            :title="t('downloads.removeMirror')"
            :aria-label="t('downloads.removeMirror')"
            @click="removeMirror(idx)"
          >
            <Trash2 :size="14" />
          </RinButton>
        </div>
      </div>

      <div class="dl-mirror-bottom">
        <div class="dl-mirror-provider">
          <RinSelect
            :model-value="mirror.provider ?? 'auto'"
            :aria-label="t('downloads.mirrorProviderLabel')"
            :options="providerOptions"
            @update:model-value="updateProvider(idx, $event)"
          />
        </div>
        <div class="dl-mirror-label">
          <RinInput
            :model-value="mirror.label"
            :placeholder="t('downloads.mirrorLabelPlaceholder')"
            @update:model-value="updateTextField(idx, 'label', $event)"
          />
        </div>
        <div class="dl-mirror-code">
          <RinInput
            :model-value="mirror.extractCode ?? ''"
            :placeholder="t('downloads.mirrorCodePlaceholder')"
            @update:model-value="updateTextField(idx, 'extractCode', $event)"
          />
        </div>
      </div>
    </div>

    <p v-if="props.invalid" class="dl-mirror-error">
      {{ t("downloads.mirrorUrlInvalid") }}
    </p>
  </RinColumn>
</template>

<style scoped lang="less">
.dl-mirror-heading { font-size: 0.8125rem; font-weight: 500; color: var(--rin-text); }

.dl-mirror-item {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  padding: 0.55rem;
  border: 1px solid var(--rin-border);
  border-radius: var(--rin-radius-sm, 0.5rem);
  background: var(--rin-surface);
}

.dl-mirror-top { display: flex; align-items: center; gap: 0.4rem; min-width: 0; }

.dl-mirror-badge {
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  border: 1px solid var(--rin-border);
  background: var(--rin-surface-muted);
  color: var(--dl-brand, var(--rin-text));
  font-size: 0.75rem;
  font-weight: 700;
  line-height: 1;
  user-select: none;

  &.is-sm { font-size: 0.65rem; letter-spacing: -0.02em; }
  &.is-xs { font-size: 0.58rem; letter-spacing: -0.03em; }
  &[data-provider="github"] { color: var(--rin-text); }
}

@supports (color: color-mix(in srgb, red, blue)) {
  .dl-mirror-badge {
    border-color: color-mix(in srgb, var(--dl-brand, var(--rin-border)) 26%, transparent);
    background: color-mix(in srgb, var(--dl-brand, var(--rin-surface-muted)) 12%, var(--rin-surface));

    &[data-provider="github"] {
      border-color: color-mix(in srgb, var(--rin-text) 20%, transparent);
      background: color-mix(in srgb, var(--rin-text) 9%, var(--rin-surface));
    }
  }
}

.dl-mirror-url { flex: 1 1 10rem; min-width: 0; }
.dl-mirror-actions { display: inline-flex; align-items: center; gap: 0.1rem; flex-shrink: 0; }

.dl-mirror-bottom {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr) minmax(0, 0.9fr);
  gap: 0.4rem;
}

@media (max-width: 520px) {
  .dl-mirror-bottom { grid-template-columns: 1fr; }
}

.dl-mirror-provider, .dl-mirror-label, .dl-mirror-code { min-width: 0; }
.dl-mirror-error { margin: 0; font-size: 0.75rem; color: var(--rin-danger, #dc2626); }
</style>