<script setup lang="ts">
import { useAdminI18n } from "@openrin/admin-runtime";
import { RinButton, RinCheckbox, RinColumn, RinDialog, RinRow } from "@openrin/ui";
import { ref, watch } from "vue";
import type { DownloadsSettings } from "../lib/types.ts";

const props = defineProps<{
  open: boolean;
  settings: DownloadsSettings;
  saving: boolean;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  submit: [payload: DownloadsSettings];
}>();

const { t } = useAdminI18n();
const showPublicPage = ref(false);

watch(
  () => [props.open, props.settings.showPublicPage] as const,
  ([isOpen, enabled]) => {
    if (isOpen) showPublicPage.value = enabled;
  },
  { immediate: true },
);

function handleSubmit(): void {
  if (props.saving) return;
  emit("submit", { showPublicPage: showPublicPage.value });
}
</script>

<template>
  <RinDialog
    :open="props.open"
    :title="t('downloads.settingsTitle')"
    @update:open="emit('update:open', $event)"
  >
    <form @submit.prevent="handleSubmit">
      <RinColumn :gap="3">
        <RinCheckbox
          v-model="showPublicPage"
          :label="t('downloads.showPublicPageLabel')"
        />
        <p class="dl-settings-hint">
          {{ t("downloads.showPublicPageHint") }}
        </p>

        <RinRow justify="end" :gap="2">
          <RinButton type="button" variant="secondary" @click="emit('update:open', false)">
            {{ t("downloads.cancel") }}
          </RinButton>
          <RinButton type="submit" variant="primary" :loading="props.saving">
            {{ t("downloads.save") }}
          </RinButton>
        </RinRow>
      </RinColumn>
    </form>
  </RinDialog>
</template>

<style scoped lang="less">
.dl-settings-hint {
  margin: 0;
  font-size: 0.78rem;
  line-height: 1.5;
  color: var(--rin-text-muted);
}
</style>
