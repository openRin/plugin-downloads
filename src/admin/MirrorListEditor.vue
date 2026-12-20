<script setup lang="ts">
import { useAdminI18n } from "@openrin/admin-runtime";
import { RinButton, RinColumn, RinInput, RinRow } from "@openrin/ui";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-vue-next";
import { type DownloadMirror, MAX_MIRRORS } from "../lib/types.ts";

const props = defineProps<{
  modelValue: DownloadMirror[];
  invalid: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: DownloadMirror[]];
}>();

const { t } = useAdminI18n();

function addMirror(): void {
  if (props.modelValue.length >= MAX_MIRRORS) return;
  emit("update:modelValue", [...props.modelValue, { label: "", url: "" }]);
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

function updateField(idx: number, field: "label" | "url", value: string): void {
  const next = [...props.modelValue];
  const target = next[idx];
  if (!target) return;
  next[idx] = { ...target, [field]: value };
  emit("update:modelValue", next);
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
      class="dl-mirror-row"
    >
      <div class="dl-mirror-label">
        <RinInput
          :model-value="mirror.label"
          :placeholder="t('downloads.mirrorLabelPlaceholder')"
          @update:model-value="updateField(idx, 'label', $event)"
        />
      </div>
      <div class="dl-mirror-url">
        <RinInput
          :model-value="mirror.url"
          :placeholder="t('downloads.mirrorUrlPlaceholder')"
          @update:model-value="updateField(idx, 'url', $event)"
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

    <p v-if="props.invalid" class="dl-mirror-error">
      {{ t("downloads.mirrorUrlInvalid") }}
    </p>
  </RinColumn>
</template>

<style scoped lang="less">
.dl-mirror-heading {
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--rin-text);
}

.dl-mirror-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}

.dl-mirror-label {
  flex: 1 1 7rem;
  min-width: 0;
}

.dl-mirror-url {
  flex: 2 1 12rem;
  min-width: 0;
}

.dl-mirror-actions {
  display: inline-flex;
  align-items: center;
  gap: 0.1rem;
  flex-shrink: 0;
}

.dl-mirror-error {
  margin: 0;
  font-size: 0.75rem;
  color: var(--rin-danger, #dc2626);
}
</style>
