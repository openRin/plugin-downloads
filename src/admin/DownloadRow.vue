<script setup lang="ts">
import { useAdminI18n } from "@openrin/admin-runtime";
import { RinBadge, RinButton, RinColumn, RinRow, toast } from "@openrin/ui";
import { Copy, Eye, EyeOff, Pencil, Trash2 } from "lucide-vue-next";
import { computed } from "vue";
import type { DownloadResourceDTO } from "../lib/types.ts";

const props = defineProps<{
  item: DownloadResourceDTO;
  busy: boolean;
}>();

const emit = defineEmits<{
  toggleStatus: [item: DownloadResourceDTO];
  edit: [item: DownloadResourceDTO];
  delete: [item: DownloadResourceDTO];
}>();

const { t } = useAdminI18n();

const statusTone = computed<"success" | "muted">(() =>
  props.item.status === "active" ? "success" : "muted",
);

const statusLabel = computed(() =>
  props.item.status === "active" ? t("downloads.statusActive") : t("downloads.statusHidden"),
);

const shortcode = computed(() => `[[download:${props.item.slug}]]`);

async function copyShortcode(): Promise<void> {
  try {
    await navigator.clipboard.writeText(shortcode.value);
    toast.success(t("downloads.shortcodeCopied"));
  } catch {
    toast.error(t("downloads.copyFailed"));
  }
}
</script>

<template>
  <article class="dl-row">
    <RinRow align="center" justify="between" :gap="3" wrap class="dl-row-head">
      <RinColumn :gap="1" class="dl-row-main">
        <RinRow align="center" :gap="2" wrap>
          <span class="dl-row-title">{{ props.item.title }}</span>
          <span v-if="props.item.version" class="dl-row-version">{{ props.item.version }}</span>
          <RinBadge :tone="statusTone">{{ statusLabel }}</RinBadge>
        </RinRow>
        <div class="dl-row-meta">
          <span>{{ t("downloads.downloadCount", { count: props.item.downloadCount }) }}</span>
          <span aria-hidden="true">·</span>
          <span>{{ t("downloads.mirrorCount", { count: props.item.mirrors.length }) }}</span>
          <template v-if="props.item.fileSize">
            <span aria-hidden="true">·</span>
            <span>{{ props.item.fileSize }}</span>
          </template>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            class="dl-shortcode-btn"
            :title="t('downloads.copyShortcode')"
            :aria-label="t('downloads.copyShortcode')"
            @click="copyShortcode"
          >
            <code class="dl-shortcode-code">{{ shortcode }}</code>
            <Copy :size="12" />
          </button>
          <template v-if="props.item.entrySlug">
            <span aria-hidden="true">·</span>
            <span>{{ t("downloads.targetEntry", { slug: props.item.entrySlug }) }}</span>
          </template>
          <span aria-hidden="true">·</span>
          <span>{{ t("downloads.sortOrderShort", { order: props.item.sortOrder }) }}</span>
        </div>
      </RinColumn>

      <RinRow :gap="1" align="center" class="dl-row-actions">
        <RinButton
          variant="ghost"
          size="sm"
          :disabled="props.busy"
          :title="props.item.status === 'active' ? t('downloads.hide') : t('downloads.show')"
          :aria-label="props.item.status === 'active' ? t('downloads.hide') : t('downloads.show')"
          @click="emit('toggleStatus', props.item)"
        >
          <EyeOff v-if="props.item.status === 'active'" :size="14" />
          <Eye v-else :size="14" />
        </RinButton>
        <RinButton
          variant="ghost"
          size="sm"
          :title="t('downloads.edit')"
          :aria-label="t('downloads.edit')"
          @click="emit('edit', props.item)"
        >
          <Pencil :size="14" />
        </RinButton>
        <RinButton
          variant="ghost"
          size="sm"
          :title="t('downloads.delete')"
          :aria-label="t('downloads.delete')"
          @click="emit('delete', props.item)"
        >
          <Trash2 :size="14" />
        </RinButton>
      </RinRow>
    </RinRow>
  </article>
</template>

<style scoped lang="less">
.dl-row {
  padding: 0.9rem 1rem;
  border-bottom: 1px solid var(--rin-border);
  background: var(--rin-surface);

  &:last-child {
    border-bottom: 0;
  }
}

.dl-row-head {
  min-width: 0;
}

.dl-row-main {
  flex: 1 1 16rem;
  min-width: 0;
}

.dl-row-title {
  font-size: 0.9375rem;
  font-weight: 500;
  color: var(--rin-text);
  overflow-wrap: anywhere;
}

.dl-row-version {
  font-size: 0.75rem;
  color: var(--rin-text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dl-row-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.75rem;
  color: var(--rin-text-muted);
  font-variant-numeric: tabular-nums;
}

.dl-shortcode-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  max-width: 100%;
  padding: 0.0625rem 0.35rem;
  border: 1px solid var(--rin-border);
  border-radius: 5px;
  background: var(--rin-surface);
  color: var(--rin-text-muted);
  font-size: 0.72rem;
  line-height: 1.4;
  cursor: pointer;
  transition: border-color 140ms ease, color 140ms ease;

  &:hover {
    border-color: var(--rin-accent);
    color: var(--rin-accent);
  }

  &:focus-visible {
    outline: 2px solid var(--rin-accent);
    outline-offset: 2px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .dl-shortcode-btn {
    transition: none;
  }
}

.dl-shortcode-code {
  font-family: var(--rin-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dl-row-actions {
  flex-shrink: 0;
}
</style>
