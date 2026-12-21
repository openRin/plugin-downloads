import { toastApiError, useAdminI18n } from "@openrin/admin-runtime";
import { confirmDialog, toast } from "@openrin/ui";
import { onMounted, ref } from "vue";
import {
  ADMIN_PAGE_SIZE,
  DEFAULT_DOWNLOADS_SETTINGS,
  type DownloadResourceDTO,
  type DownloadStatus,
  type DownloadsSettings,
} from "../lib/types.ts";
import { type DownloadPayload, downloadsApi } from "./api.ts";

export function useDownloadsAdmin() {
  const { t } = useAdminI18n();

  const items = ref<DownloadResourceDTO[]>([]);
  const total = ref(0);
  const page = ref(1);
  const query = ref("");
  const statusFilter = ref<DownloadStatus | "">("");
  const loading = ref(false);
  const hasLoaded = ref(false);
  const busyIds = ref<Set<number>>(new Set());

  const dialogOpen = ref(false);
  const editingItem = ref<DownloadResourceDTO | null>(null);
  const saving = ref(false);

  const settings = ref<DownloadsSettings>({ ...DEFAULT_DOWNLOADS_SETTINGS });
  const settingsOpen = ref(false);
  const savingSettings = ref(false);

  async function loadSettings(): Promise<void> {
    try {
      const res = await downloadsApi.getSettings();
      settings.value = { showPublicPage: Boolean(res.settings?.showPublicPage) };
    } catch (err) {
      toastApiError(err, t("downloads.settingsTitle"));
    }
  }

  function openSettings(): void {
    settingsOpen.value = true;
  }

  async function saveSettings(next: DownloadsSettings): Promise<void> {
    if (savingSettings.value) return;
    savingSettings.value = true;
    try {
      const res = await downloadsApi.updateSettings(next);
      settings.value = { showPublicPage: Boolean(res.settings?.showPublicPage) };
      settingsOpen.value = false;
      toast.success(t("downloads.settingsSaved"));
    } catch (err) {
      toastApiError(err, t("downloads.saveFailed"));
    } finally {
      savingSettings.value = false;
    }
  }

  async function loadItems(targetPage = page.value): Promise<void> {
    loading.value = true;
    try {
      const res = await downloadsApi.list({
        page: targetPage,
        pageSize: ADMIN_PAGE_SIZE,
        status: statusFilter.value,
        q: query.value,
      });
      items.value = res.items;
      total.value = res.total;
      page.value = res.page;
      hasLoaded.value = true;
    } catch (err) {
      toastApiError(err, t("downloads.loading"));
    } finally {
      loading.value = false;
    }
  }

  function handleSearch(): void {
    void loadItems(1);
  }

  function handleStatusChange(next: string | number): void {
    statusFilter.value = next === "active" || next === "hidden" ? next : "";
    void loadItems(1);
  }

  function goToPage(nextPage: number): void {
    void loadItems(nextPage);
  }

  function openCreate(): void {
    editingItem.value = null;
    dialogOpen.value = true;
  }

  function openEdit(item: DownloadResourceDTO): void {
    editingItem.value = item;
    dialogOpen.value = true;
  }

  async function saveItem(payload: DownloadPayload): Promise<void> {
    if (saving.value) return;
    saving.value = true;
    try {
      if (editingItem.value) {
        await downloadsApi.update(editingItem.value.id, payload);
      } else {
        await downloadsApi.create(payload);
      }
      toast.success(t("downloads.saved"));
      dialogOpen.value = false;
      await loadItems(editingItem.value ? page.value : 1);
    } catch (err) {
      toastApiError(err, t("downloads.saveFailed"));
    } finally {
      saving.value = false;
    }
  }

  async function toggleStatus(item: DownloadResourceDTO): Promise<void> {
    if (busyIds.value.has(item.id)) return;
    busyIds.value = new Set(busyIds.value).add(item.id);
    try {
      const res = await downloadsApi.toggleStatus(item.id);
      toast.success(
        res.item.status === "hidden" ? t("downloads.hiddenToast") : t("downloads.shownToast"),
      );
      await loadItems(page.value);
    } catch (err) {
      toastApiError(err, t("downloads.saveFailed"));
    } finally {
      const next = new Set(busyIds.value);
      next.delete(item.id);
      busyIds.value = next;
    }
  }

  async function removeItem(item: DownloadResourceDTO): Promise<void> {
    const confirmed = await confirmDialog({
      title: t("downloads.deleteTitle"),
      description: t("downloads.deleteConfirm", { title: item.title }),
      tone: "danger",
    });
    if (!confirmed) return;
    try {
      await downloadsApi.remove(item.id);
      toast.success(t("downloads.deleted"));
      const nextPage = items.value.length === 1 && page.value > 1 ? page.value - 1 : page.value;
      await loadItems(nextPage);
    } catch (err) {
      toastApiError(err, t("downloads.delete"));
    }
  }

  onMounted(() => {
    void loadItems(1);
    void loadSettings();
  });

  return {
    t,
    items,
    total,
    page,
    pageSize: ADMIN_PAGE_SIZE,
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
  };
}
