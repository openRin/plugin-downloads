<script setup lang="ts">
import { Cloud, Download, Send, Zap } from "lucide-vue-next";
import { type Component, computed } from "vue";
import {
  type LucideProviderIconName,
  PROVIDER_ICON_DEFS,
  PROVIDER_LUCIDE_ICONS,
} from "../lib/provider-icons.ts";
import type { DownloadProvider } from "../lib/providers.ts";

const props = withDefaults(
  defineProps<{
    provider: DownloadProvider;
    size?: number;
  }>(),
  { size: 15 },
);

const LUCIDE_COMPONENTS: Readonly<Record<LucideProviderIconName, Component>> = {
  download: Download,
  zap: Zap,
  send: Send,
  cloud: Cloud,
};

const iconDef = computed(() => PROVIDER_ICON_DEFS[props.provider] ?? null);
const lucideComponent = computed(() => {
  const name = PROVIDER_LUCIDE_ICONS[props.provider] ?? "cloud";
  return LUCIDE_COMPONENTS[name];
});
</script>

<template>
  <svg
    v-if="iconDef && iconDef.mode === 'stroke'"
    xmlns="http://www.w3.org/2000/svg"
    :width="props.size"
    :height="props.size"
    :viewBox="iconDef.viewBox"
    fill="none"
    stroke="currentColor"
    :stroke-width="iconDef.strokeWidth ?? 2"
    stroke-linecap="round"
    stroke-linejoin="round"
    class="dl-provider-svg"
    aria-hidden="true"
  >
    <component
      :is="el[0]"
      v-for="(el, i) in iconDef.elements"
      :key="i"
      v-bind="el[1]"
    />
  </svg>
  <svg
    v-else-if="iconDef"
    xmlns="http://www.w3.org/2000/svg"
    :width="props.size"
    :height="props.size"
    :viewBox="iconDef.viewBox"
    fill="currentColor"
    class="dl-provider-svg"
    aria-hidden="true"
  >
    <component
      :is="el[0]"
      v-for="(el, i) in iconDef.elements"
      :key="i"
      v-bind="el[1]"
    />
  </svg>
  <component :is="lucideComponent" v-else :size="props.size" class="dl-provider-svg" aria-hidden="true" />
</template>

<style scoped lang="less">
.dl-provider-svg {
  display: block;
  flex-shrink: 0;
}
</style>
