import { apiRequest, mutateJson } from "@openrin/admin-runtime";
import type {
  DownloadMirror,
  DownloadResourceDTO,
  DownloadStatus,
  DownloadsSettings,
  PaginatedDownloadsResult,
} from "../lib/types.ts";

const BASE = "/api/v1/admin/downloads";

export interface DownloadPayload {
  title: string;
  slug?: string;
  entrySlug?: string | null;
  version?: string | null;
  fileSize?: string | null;
  license?: string | null;
  extractCode?: string | null;
  note?: string | null;
  mirrors: DownloadMirror[];
  status: DownloadStatus;
  sortOrder: number;
}

export const downloadsApi = {
  list(params: {
    page: number;
    pageSize: number;
    status?: DownloadStatus | "";
    q?: string;
  }): Promise<PaginatedDownloadsResult> {
    const qs = new URLSearchParams({
      page: String(params.page),
      pageSize: String(params.pageSize),
    });
    if (params.status) qs.set("status", params.status);
    if (params.q?.trim()) qs.set("q", params.q.trim());
    return apiRequest<PaginatedDownloadsResult>(`${BASE}?${qs.toString()}`, { method: "GET" });
  },

  create(payload: DownloadPayload): Promise<{ item: DownloadResourceDTO }> {
    return mutateJson<{ item: DownloadResourceDTO }>("POST", BASE, payload);
  },

  update(id: number, payload: Partial<DownloadPayload>): Promise<{ item: DownloadResourceDTO }> {
    return mutateJson<{ item: DownloadResourceDTO }>("PUT", `${BASE}/${id}`, payload);
  },

  toggleStatus(id: number): Promise<{ item: DownloadResourceDTO }> {
    return apiRequest<{ item: DownloadResourceDTO }>(`${BASE}/${id}/toggle-status`, {
      method: "POST",
    });
  },

  remove(id: number): Promise<{ ok: boolean }> {
    return apiRequest<{ ok: boolean }>(`${BASE}/${id}`, { method: "DELETE" });
  },

  getSettings(): Promise<{ settings: DownloadsSettings }> {
    return apiRequest<{ settings: DownloadsSettings }>(`${BASE}/settings`, { method: "GET" });
  },

  updateSettings(payload: DownloadsSettings): Promise<{ settings: DownloadsSettings }> {
    return mutateJson<{ settings: DownloadsSettings }>("PUT", `${BASE}/settings`, payload);
  },
};
