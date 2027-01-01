import {
  apiClient,
  AppNotification,
  ManagerDashboardData,
  KnowledgeArticle,
  RemoteSupportType,
  Ticket,
  TicketEmployeeOption,
  TicketResolutionMetrics,
  TicketCategory,
  TicketList,
  TicketProgressList,
  TicketProgressUpdate,
  TicketPriority,
  TicketStatus,
} from "./api";

export interface TicketFilters {
  status?: TicketStatus;
  priority?: TicketPriority;
  category?: TicketCategory;
  branch?: string;
  closed?: boolean;
  personalHistory?: boolean;
  from?: string;
  to?: string;
  assignedAdminId?: string;
  sortBy?: "createdAt" | "priority" | "ticketNumber";
  sortOrder?: "asc" | "desc";
  skip?: number;
  take?: number;
}

export interface TicketAnalyticsFilters {
  from?: string;
  to?: string;
  status?: TicketStatus;
  priority?: TicketPriority;
  category?: TicketCategory;
  branch?: string;
  assignedAdminId?: string;
  trendGroup?: "day" | "week" | "month";
}

export interface TicketAnalyticsSummary {
  generatedAt: string;
  kpis: { total: number; open: number; inProgress: number; waitingUser: number; resolved: number; closed: number; overdue: number; reopened: number };
  byStatus: Array<{ key: TicketStatus; count: number; percent: number }>;
  byPriority: Array<{ key: TicketPriority; count: number; percent: number }>;
  byCategory: Array<{ key: TicketCategory; count: number; percent: number }>;
  byBranch: Array<{ name: string; count: number; percent: number }>;
  trend: Array<{ period: string; created: number; resolved: number }>;
  technicians: Array<{ id: string; name: string; assigned: number; resolved: number; averageResolutionMinutes: number | null }>;
  performance: {
    averageResolutionMinutes: number | null;
    resolutionMetrics: TicketResolutionMetrics;
    openBacklog: number;
    overdue: number;
    reopened: number;
    sla: {
      responseCompliant: { compliant: number; total: number; percent: number | null };
      resolutionCompliant: { compliant: number; total: number; percent: number | null };
    };
  };
}

export interface TicketAnalyticsTable {
  items: Array<{
    id: string; ticketNumber: number; title: string; status: TicketStatus; priority: TicketPriority;
    category: TicketCategory; branch: string; assignedAdminName: string | null; createdAt: string;
  }>;
  total: number; page: number; pageSize: number; pageCount: number;
}

export const ticketsApi = {
  branches: () => apiClient.get<Array<{ name: string }>>("/tickets/branches"),
  get: (id: string) => apiClient.get<Ticket>(`/tickets/${id}`),
  analyticsSummary: (filters: TicketAnalyticsFilters = {}) =>
    apiClient.get<TicketAnalyticsSummary>("/tickets/analytics/summary", { params: filters }),
  analyticsTable: (filters: TicketAnalyticsFilters & { search?: string; sortBy?: string; sortOrder?: string; page?: number; pageSize?: number } = {}) =>
    apiClient.get<TicketAnalyticsTable>("/tickets/analytics/table", { params: filters }),
  analyticsExport: (filters: TicketAnalyticsFilters & { search?: string } = {}) =>
    apiClient.get<Blob>("/tickets/analytics/export", { params: filters, responseType: "blob" }),
  list: (filters: TicketFilters = {}) => apiClient.get<TicketList>("/tickets", { params: filters }),
  employees: (params: { search?: string; branch?: string; skip?: number; take?: number } = {}) =>
    apiClient.get<{ data: TicketEmployeeOption[]; total: number; skip: number; take: number }>(
      "/tickets/employees",
      { params },
    ),
  openQueue: (filters: Pick<TicketFilters, "branch" | "priority" | "category" | "skip" | "take"> = {}) =>
    apiClient.get<TicketList>("/tickets/open-queue", { params: filters }),
  branch: (branch: string, filters: TicketFilters = {}) =>
    apiClient.get<TicketList>(`/tickets/admin/branch/${encodeURIComponent(branch)}`, { params: filters }),
  managerList: (filters: TicketFilters = {}) =>
    apiClient.get<TicketList>("/tickets/manager/tickets", { params: filters }),
  create: (input: {
    title: string;
    description: string;
    category: TicketCategory;
    priority: TicketPriority;
    branch?: string;
    departmentId?: string;
    requesterId?: string;
    requesterEmail?: string;
    requesterName?: string;
    requesterLocation?: string;
    requesterPhone?: string;
    createdAt?: string;
    remoteSupportType?: RemoteSupportType;
    remoteSupportId?: string;
    remoteSupportMethods?: RemoteSupportType[];
    vncId?: string;
    anydeskId?: string;
    affectedEmployeeId?: string;
    reportedBy?: string;
    reportedVia?: "Phone" | "Walk-in" | "Other";
  }) => apiClient.post<Ticket>("/tickets", input),
  update: (
    id: string,
    input: {
      title?: string;
      description?: string;
      category?: TicketCategory;
      status?: TicketStatus;
      priority?: TicketPriority;
      remoteSupportType?: RemoteSupportType | null;
      remoteSupportId?: string | null;
      createdAt?: string;
    },
  ) => apiClient.patch<Ticket>(`/tickets/${id}`, input),
  close: (id: string) => apiClient.post<Ticket>(`/tickets/${id}/close`),
  comment: (id: string, content: string) =>
    apiClient.post(`/tickets/${id}/comment`, { content }),
  assign: (id: string, assignedAdminId: string, reason?: string) =>
    apiClient.patch<Ticket>(`/tickets/${id}/assign`, {
      assignedAdminId,
      ...(reason ? { reason } : {}),
    }),
  progress: (id: string, skip = 0, take = 15) =>
    apiClient.get<TicketProgressList>(`/tickets/${id}/progress`, { params: { skip, take } }),
  addProgress: (id: string, content: string) =>
    apiClient.post<TicketProgressUpdate>(`/tickets/${id}/progress`, { content }),
  upload: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return apiClient.post(`/tickets/${id}/attachments`, form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },
  getAttachment: (ticketId: string, attachmentId: string) =>
    apiClient.get<{ fileName: string; fileUrl: string }>(
      `/tickets/${ticketId}/attachments/${attachmentId}`,
    ),
  adminDashboard: (branch?: string) => apiClient.get<{
    branch: string | null;
    open: number;
    inProgress: number;
    closed: number;
    high: number;
    urgent: number;
  }>("/tickets/admin/dashboard", { params: branch ? { branch } : {} }),
  managerDashboard: (filters: TicketFilters = {}) =>
    apiClient.get<ManagerDashboardData>("/tickets/manager/dashboard", { params: filters }),
  transferTargets: () => apiClient.get<Array<{
    id: string;
    username: string;
    fullName: string;
    branch: string | null;
  }>>("/tickets/admin/transfer-targets"),
  transferInbox: () => apiClient.get<Array<{
    id: string;
    requesterName: string;
    requesterUsername: string;
    message: string | null;
    createdAt: string;
    ticket: Pick<Ticket, "id" | "title" | "branch" | "status" | "priority">;
  }>>("/tickets/admin/transfers/inbox"),
  requestTransfer: (ticketId: string, targetAdminId: string, message?: string) =>
    apiClient.post(`/tickets/${ticketId}/transfer-requests`, { targetAdminId, message }),
  respondToTransfer: (requestId: string, approve: boolean) =>
    apiClient.post(`/tickets/transfer-requests/${requestId}/${approve ? "approve" : "reject"}`),
  cancelTransfer: (requestId: string, reason?: string) =>
    apiClient.post(`/tickets/transfer-requests/${requestId}/cancel`, {
      ...(reason ? { reason } : {}),
    }),
  notifications: (params: { unreadOnly?: boolean; skip?: number; take?: number } = {}) =>
    apiClient.get<{ data: AppNotification[]; total: number; unread: number; skip: number; take: number }>(
      "/notifications",
      { params },
    ),
  markNotificationRead: (id: string) => apiClient.post(`/notifications/${id}/read`),
  markAllNotificationsRead: () => apiClient.post<{ updated: number }>("/notifications/read-all"),
  managerStats: () => apiClient.get("/tickets/manager/stats"),
  knowledgeList: (q?: string) =>
    apiClient.get<KnowledgeArticle[]>("/knowledge-base", { params: q?.trim() ? { q: q.trim() } : {} }),
  knowledgeCreate: (input: {
    title: string;
    problem: string;
    solution: string;
    keywords?: string;
  }) => apiClient.post<KnowledgeArticle>("/knowledge-base", input),
  knowledgeUpdate: (
    articleId: string,
    input: { title: string; problem: string; solution: string; keywords?: string },
  ) => apiClient.patch<KnowledgeArticle>(`/knowledge-base/${articleId}`, input),
  knowledgeDelete: (articleId: string) =>
    apiClient.delete<{ id: string }>(`/knowledge-base/${articleId}`),
  knowledgeUpload: (articleId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return apiClient.post(`/knowledge-base/${articleId}/attachments`, form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },
  knowledgeAttachment: (articleId: string, attachmentId: string) =>
    apiClient.get<{ fileName: string; fileUrl: string; mimeType: string }>(
      `/knowledge-base/${articleId}/attachments/${attachmentId}`,
    ),
};
