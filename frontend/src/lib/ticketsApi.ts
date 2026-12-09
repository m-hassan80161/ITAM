import {
  apiClient,
  ManagerDashboardData,
  KnowledgeArticle,
  RemoteSupportType,
  Ticket,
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

export const ticketsApi = {
  branches: () => apiClient.get<Array<{ name: string }>>("/tickets/branches"),
  list: (filters: TicketFilters = {}) => apiClient.get<TicketList>("/tickets", { params: filters }),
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
  assign: (id: string, assignedAdminId: string) =>
    apiClient.patch<Ticket>(`/tickets/${id}/assign`, { assignedAdminId }),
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
    waitingUser: number;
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
