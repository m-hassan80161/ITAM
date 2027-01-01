import axios from "axios";

const configuredApiBase = import.meta.env.VITE_API_BASE_URL;
const API_BASE = configuredApiBase
  ? /^https?:\/\//i.test(configuredApiBase)
    ? configuredApiBase
    : `/${configuredApiBase.replace(/^\/+/, "")}`
  : "/api/v1";

const api = axios.create({
  baseURL: API_BASE,
  headers: { "Content-Type": "application/json" },
  withCredentials: true,
});
const requestStartedAt = new WeakMap<object, number>();
api.interceptors.request.use((config) => {
  requestStartedAt.set(config, Date.now());
  return config;
});
api.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isAxiosError(error) && error.config) {
      const path = error.config.url ?? "";
      if (!path.includes("/logs/client") && !path.includes("/auth/")) {
        const statusCode = error.response?.status;
        const startedAt = requestStartedAt.get(error.config);
        const endpoint = `${(error.config.method ?? "get").toUpperCase()} ${path.split("?")[0]}`;
        void api.post("/logs/client", {
          level: statusCode && statusCode < 500 ? "WARNING" : "ERROR",
          message: statusCode ? `Frontend request failed (${statusCode})` : "Frontend request failed without a response",
          endpoint,
          ...(statusCode ? { statusCode } : {}),
          ...(startedAt ? { responseTime: Date.now() - startedAt } : {}),
          details: { statusCode: statusCode ?? null },
        }).catch((logError: unknown) => {
          console.error("Unable to submit frontend log event", logError);
        });
      }
    }
    return Promise.reject(error);
  },
);
export const apiClient = api;

export const authApi = {
  login: (username: string, password: string, rememberMe = false) =>
    api.post("/auth/login", { username, password, rememberMe }),
  registrationBranches: () => api.get<Array<{ name: string }>>("/auth/registration/branches"),
  registrationDepartments: () =>
    api.get<Array<{ id: string; name: string }>>("/auth/registration/departments"),
  requestRegistrationCode: (email: string) =>
    api.post("/auth/registration/code", { email }),
  completeRegistration: (registration: {
    email: string;
    code: string;
    fullName: string;
    password: string;
    branch: string;
    department: string;
    phone?: string;
  }) => api.post("/auth/registration/complete", registration),
  requestPasswordReset: (email: string) =>
    api.post("/auth/password-reset/request", { email }),
  completePasswordReset: (input: { email: string; code: string; password: string }) =>
    api.post("/auth/password-reset/complete", input),
  me: () => api.get("/auth/me"),
  logout: () => api.post("/auth/logout"),
  settings: () => api.get("/auth/settings"),
  updateSettings: (settings: {
    currentPassword: string;
    username: string;
    newPassword?: string;
  }) => api.put("/auth/settings", settings),
  users: () => api.get("/auth/users"),
  createUser: (user: CreateLocalUserInput) => api.post("/auth/users", user),
  createEmployee: (employee: CreateEmployeeInput) =>
    api.post<TicketEmployeeOption>("/auth/employees", employee),
  updateUser: (id: string, user: UpdateLocalUserInput) => api.patch(`/auth/users/${id}`, user),
  deleteUser: (id: string, permanentlyAfter30Days: boolean) =>
    api.delete(`/auth/users/${id}`, { data: { permanentlyAfter30Days } }),
  admins: () => api.get<ManagedAdmin[]>("/auth/admins"),
  assignAdminBranch: (adminId: string, branch: string) =>
    api.put(`/auth/admins/${adminId}/branch`, { branch }),
  cpanelAccounts: (prefix?: string, search?: string) =>
    api.get<CpanelAccount[]>("/auth/cpanel/accounts", {
      params: {
        ...(prefix?.trim() ? { prefix: prefix.trim() } : {}),
        ...(search?.trim() ? { search: search.trim() } : {}),
      },
    }),
  cpanelAssignmentEmails: (search: string) =>
    api.get<CpanelAssignmentEmail[]>("/auth/cpanel/assignment-emails", {
      params: search.trim() ? { search: search.trim() } : {},
    }),
  addCpanelAccount: (email: string, displayName?: string) =>
    api.post<CpanelAccount>("/auth/cpanel/accounts", { email, ...(displayName?.trim() ? { displayName: displayName.trim() } : {}) }),
  importCpanelAccounts: (emails: string[]) =>
    api.post<{ imported: number; skipped: number }>("/auth/cpanel/accounts/import", { emails }),
  importCpanelCsv: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api.post<{ processed: number; duplicates: number }>("/auth/cpanel/accounts/import-csv", form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },
  deleteCpanelAccount: (username: string) =>
    api.delete<{ username: string }>(`/auth/cpanel/accounts/${encodeURIComponent(username)}`),
};

export interface CpanelAccount {
  username: string;
  displayName: string | null;
  domain: string;
  hostingAccountUsername: string | null;
  status: "ACTIVE" | "SUSPENDED" | "MISSING";
  lastSyncedAt: string;
  lastSeenAt: string;
  itamAccountId: string | null;
  itamAccount: Pick<AppUser, "id" | "username" | "fullName" | "role" | "branch"> & {
    isActive: boolean;
    authProvider: "LOCAL" | "CPANEL";
  } | null;
}

export interface CpanelAssignmentEmail {
  username: string;
  displayName: string | null;
}

export type UserRole = "EMPLOYEE" | "ADMIN" | "MANAGER" | "SUPER_ADMIN";
export type TicketCategory = "HARDWARE" | "SOFTWARE" | "NETWORK" | "PRINTER" | "OTHER";
export type TicketPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type TicketStatus = "OPEN" | "IN_PROGRESS" | "CLOSED";

export type NotificationType =
  | "TICKET_ASSIGNED"
  | "TRANSFER_REQUESTED"
  | "TRANSFER_ACCEPTED"
  | "TRANSFER_REJECTED"
  | "TRANSFER_CANCELLED"
  | "TICKET_REASSIGNED"
  | "TICKET_CLOSED"
  | "TICKET_REOPENED"
  | "TICKET_STATUS_CHANGED";

export interface AppNotification {
  id: string;
  userId: string;
  ticketId: string | null;
  type: NotificationType;
  title: string;
  message: string;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface TicketAssignmentHistoryEntry {
  id: string;
  action: string;
  actorId: string | null;
  actorName: string;
  previousOwnerId: string | null;
  previousOwnerName: string | null;
  newOwnerId: string | null;
  newOwnerName: string | null;
  previousStatus: TicketStatus | null;
  newStatus: TicketStatus | null;
  reason: string | null;
  createdAt: string;
}

export interface AppUser {
  id: string;
  username: string;
  fullName: string;
  phone?: string | null;
  department?: string | null;
  role: UserRole;
  authProvider?: "LOCAL" | "CPANEL";
  branch: string | null;
  managedBranches: string[];
  permissions?: string[];
}

export interface CreateLocalUserInput {
  username: string;
  fullName: string;
  phone?: string;
  password: string;
  role: UserRole;
  branch?: string;
  managedBranches?: string[];
}

export interface CreateEmployeeInput {
  fullName: string;
  username: string;
  phone?: string;
  password: string;
  branch: string;
  department: string;
}

export interface UpdateLocalUserInput {
  username?: string;
  fullName?: string;
  phone?: string | null;
  password?: string;
  role?: UserRole;
  branch?: string | null;
  managedBranches?: string[];
  isActive?: boolean;
}

export type RemoteSupportType = "VNC" | "ANYDESK" | "ON_LOCATION";
export type LookupKind = "DEPARTMENT" | "RECURRING_ISSUE" | "MAINTENANCE_ACTION";
export interface LookupOption {
  id: string;
  kind: LookupKind;
  name: string;
  isActive: boolean;
  updatedAt?: string;
}

export interface BranchOption {
  name: string;
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ManagedAdmin {
  id: string;
  username: string;
  fullName: string;
  branch: string | null;
  isActive: boolean;
}

export interface TicketComment {
  id: string;
  content: string;
  createdAt: string;
  authorUsername: string;
  authorName: string;
  author: Pick<AppUser, "id" | "username" | "fullName" | "role"> | null;
}

export interface TicketEmployeeOption {
  id: string;
  username: string;
  fullName: string;
  verifiedEmail: string | null;
  phone: string | null;
  department: string | null;
  branch: string | null;
  role: UserRole;
}

export interface Ticket {
  id: string;
  ticketNumber: number;
  title: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  remoteSupportType: RemoteSupportType | null;
  remoteSupportId: string | null;
  remoteSupportMethods?: RemoteSupportType[];
  vncId?: string | null;
  anydeskId?: string | null;
  branch: string;
  department: string;
  requesterId: string | null;
  requesterName: string;
  requesterEmail: string | null;
  requesterPhone: string | null;
  requesterLocation: string | null;
  originBranch: string;
  affectedEmployeeId?: string | null;
  reportedBy?: string | null;
  reportedVia?: "Phone" | "Walk-in" | "Other" | null;
  requesterUsername: string;
  requester: Pick<AppUser, "id" | "username" | "fullName"> | null;
  assignedAdminId: string | null;
  assignedAdmin: Pick<AppUser, "id" | "username" | "fullName"> | null;
  assignedAdminName: string | null;
  assignedAdminUsername: string | null;
  comments: TicketComment[];
  transferRequests?: Array<{
    id: string;
    targetAdminId: string | null;
    targetName: string;
    createdAt: string;
  }>;
  assignmentHistory?: TicketAssignmentHistoryEntry[];
  createdById?: string | null;
  assignedById?: string | null;
  attachments: Array<{ id: string; fileName: string; fileSize: number; createdAt: string }>;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  assignedAt: string | null;
  closedAt: string | null;
  waitingUserStartedAt: string | null;
  waitingUserDurationMs: number;
}

export interface KnowledgeArticle {
  id: string;
  title: string;
  problem: string;
  solution: string;
  keywords: string;
  authorName: string;
  lastEditedByName: string | null;
  createdAt: string;
  updatedAt: string;
  attachments: Array<{
    id: string;
    fileName: string;
    fileSize: number;
    mimeType: string;
    createdAt: string;
  }>;
}

export interface TicketList {
  data: Ticket[];
  total: number;
}

export interface TicketProgressUpdate {
  id: string;
  ticketId: string;
  authorId: string | null;
  authorUsername: string;
  authorName: string;
  content: string;
  createdAt: string;
}

export interface TicketProgressList {
  data: TicketProgressUpdate[];
  total: number;
  skip: number;
  take: number;
}

export interface TicketResolutionMetrics {
  includedCount: number;
  excludedMissingResolvedAtCount: number;
  excludedInvalidTimestampCount: number;
  historyCompleteCount: number;
  historyEstimatedCount: number;
  gross: { averageMinutes: number | null; medianMinutes: number | null };
  net: { averageMinutes: number | null; medianMinutes: number | null };
}

export interface ManagerDashboardData {
  total: number;
  open: number;
  inProgress: number;
  waitingUser: number;
  closed: number;
  highPriority: number;
  urgentPriority: number;
  adminCount: number;
  averageResolutionMinutes: number | null;
  resolutionMetrics: TicketResolutionMetrics;
  byBranch: Array<{ branch: string; total: number }>;
  recurrentProblems: Array<{ title: string; category: string; total: number }>;
  monthlyTickets: Array<{ month: string; total: number }>;
  admins: Array<{
    id: string;
    username: string;
    fullName: string;
    branch: string | null;
    assignedTickets: number;
    resolvedTickets: number;
    averageResolutionMinutes: number | null;
    resolutionMetricsCount: number;
  }>;
}

export interface DeviceMovement {
  id: string;
  type: string;
  source: string;
  previousOwnerId: string | null;
  newOwnerId: string | null;
  previousEmail: string | null;
  newEmail: string | null;
  previousBranch: string | null;
  newBranch: string | null;
  actorId: string | null;
  occurredAt: string;
}

export const inventoryApi = {
  list: (skip = 0, take = 50, softwareName = "", computerName = "", branch = "") =>
    api.get<InventoryListResponse>("/inventory", {
      params: {
        skip,
        take,
        softwareName: softwareName || undefined,
        computerName: computerName || undefined,
        branch: branch || undefined,
      },
    }),
  detail: (id: string) => api.get(`/inventory/${id}`),
  resolveBarcode: (code: string) =>
    api.get<{ id: string }>(`/inventory/barcode/${encodeURIComponent(code)}`),
  movements: (id: string, cursor?: string) =>
    api.get<{ data: DeviceMovement[]; nextCursor: string | null }>(`/inventory/${id}/movements`, {
      params: { take: 10, cursor },
    }),
  myEquipment: (params: {
    deviceSkip: number;
    deviceTake: number;
    assetSkip: number;
    assetTake: number;
  }) => api.get<MyEquipmentResponse>("/inventory/mine", { params }),
  deviceOwners: (search = "") =>
    api.get<DeviceOwnerOption[]>("/inventory/owners", { params: { search: search || undefined } }),
  assignDeviceOwner: (deviceId: string, ownerId: string | null, displayName?: string) =>
    api.put<{ id: string; owner: Pick<DeviceOwnerOption, "id" | "username" | "fullName" | "displayName"> | null }>(
      `/inventory/${deviceId}/owner`,
      { ownerId, ...(displayName?.trim() ? { displayName: displayName.trim() } : {}) },
    ),
  remove: (id: string) => api.delete(`/inventory/${id}`),
  addComponent: (deviceId: string, component: DeviceComponentInput) =>
    api.post(`/inventory/${deviceId}/components`, component),
  updateComponent: (
    deviceId: string,
    componentId: string,
    component: DeviceComponentInput,
  ) => api.put(`/inventory/${deviceId}/components/${componentId}`, component),
  removeComponent: (deviceId: string, componentId: string) =>
    api.delete(`/inventory/${deviceId}/components/${componentId}`),
  exportDevices: (branch?: string, softwareName?: string, computerName?: string) =>
    api.get<ExportDevice[]>("/inventory/export", {
      params: {
        branch: branch || undefined,
        softwareName: softwareName?.trim() || undefined,
        computerName: computerName?.trim() || undefined,
      },
    }),
  /**
   * Hardware Inventory Report (`.xlsx`). Honours the same filters and device
   * scope as `exportDevices`; the response is a binary Excel workbook.
   */
  exportHardwareInventory: (
    params: { branch?: string; softwareName?: string; computerName?: string; lang?: "ar" | "en" } = {},
  ) =>
    api.get<Blob>("/inventory/export/hardware-inventory.xlsx", {
      params: {
        branch: params.branch?.trim() || undefined,
        softwareName: params.softwareName?.trim() || undefined,
        computerName: params.computerName?.trim() || undefined,
        lang: params.lang === "en" ? "en" : undefined,
      },
      responseType: "blob",
    }),
  branchPatterns: () => api.get<BranchPattern[]>("/inventory/branch-patterns"),
  branches: (includeInactive = false) =>
    api.get<BranchOption[]>("/inventory/branches", {
      params: includeInactive ? { includeInactive: true } : {},
    }),
  createBranch: (name: string) => api.post<{ name: string }>("/inventory/branches", { name }),
  updateBranch: (name: string, input: { name?: string; isActive?: boolean }) =>
    api.patch<BranchOption>(`/inventory/branches/${encodeURIComponent(name)}`, input),
  deleteBranch: (name: string) => api.delete(`/inventory/branches/${encodeURIComponent(name)}`),
  createBranchPattern: (rule: Omit<BranchPattern, "id" | "createdById" | "createdAt" | "updatedAt">) =>
    api.post<BranchPattern>("/inventory/branch-patterns", rule),
  deleteBranchPattern: (id: string) => api.delete(`/inventory/branch-patterns/${id}`),
};

export interface BranchPattern {
  id: string;
  source: "DOMAIN" | "COMPUTER_NAME";
  pattern: string;
  branch: string;
  createdById: string;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryListItem {
  id: string;
  barcodeNumber?: number;
  computerName: string;
  computerManufacturer?: string | null;
  computerModel?: string | null;
  computerSerialNumber?: string | null;
  ipAddresses: string[];
  loggedInUser?: string | null;
  osName?: string | null;
  osVersion?: string | null;
  formFactor?: "LAPTOP" | "PC" | "UNKNOWN" | null;
  lastSeenAt: string;
  branch?: string | null;
  owner?: Pick<DeviceOwnerOption, "id" | "username" | "fullName" | "displayName"> | null;
  linkedAsset?: {
    id: string;
    assetCode: string;
    /** Employee recorded in the Asset Register for the linked tracked asset. */
    employee?: { id: string; name: string; email: string | null } | null;
  } | null;
  software?: Array<{ id: string; name: string; version: string }>;
  installedSoftware?: Array<{ id: string; name: string; version: string }>;
}

export interface InventoryListResponse {
  data: InventoryListItem[];
  total: number;
}

export interface DeviceOwnerOption {
  id: string;
  username: string;
  fullName: string;
  branch: string | null;
  displayName?: string | null;
}

export interface MyEquipmentResponse {
  devices: {
    data: Array<{
      id: string;
      computerName: string;
      formFactor: "LAPTOP" | "PC" | "UNKNOWN" | null;
      osName: string | null;
      osVersion: string | null;
      lastSeenAt: string;
    }>;
    total: number;
  };
  assets: {
    data: Array<{
      id: string;
      assetCode: string;
      type: AssetType;
      typeOption?: AssetTypeOption | null;
      modelName: string;
      serialNumber: string | null;
      location: string;
      branch: string | null;
      department: string | null;
    }>;
    total: number;
  };
}

export type AssetType = string;

export interface AssetTypeOption {
  id: string;
  nameAr: string;
  nameEn: string;
  codePrefix: string;
  isActive: boolean;
  createdAt?: string;
}

export type AssetRetirementReason = "BROKEN" | "OBSOLETE" | "LOST_OR_STOLEN" | "OTHER";

export interface TrackedAsset {
  id: string;
  assetCode: string;
  type: AssetType;
  typeOption?: AssetTypeOption | null;
  modelName: string;
  serialNumber: string | null;
  manufacturerSerialNumber: string | null;
  location: string;
  branch: string | null;
  department: string | null;
  employee: AssetEmployee | null;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  retiredAt?: string | null;
  retirementReason?: AssetRetirementReason | null;
  retirementNotes?: string | null;
  retiredByName?: string | null;
  locationHistory?: AssetLocationHistory[];
  maintenance?: AssetMaintenance[];
  photos?: AssetPhoto[];
  device?: AssetLinkedDevice | null;
}

export interface AssetLinkedDevice {
  id: string;
  computerName: string;
  loggedInUser: string | null;
  osName: string | null;
  osVersion: string | null;
  osBuild: string | null;
  domain: string | null;
  ipAddresses: string[];
  formFactor: "LAPTOP" | "PC" | null;
  computerManufacturer: string | null;
  computerModel: string | null;
  computerSerialNumber: string | null;
  lastSeenAt: string;
  cpu: { model: string; cores: number; threads: number; clockSpeedMhz: number } | null;
  motherboard: { manufacturer: string; model: string } | null;
  ramModules: Array<{ capacityGb: number }>;
}

export interface AssetEmployee {
  id: string;
  name: string;
  email: string | null;
}

export interface AssetLocationHistory {
  id: string;
  assetId: string;
  fromLocation: string | null;
  toLocation: string;
  fromDepartment: string | null;
  toDepartment: string | null;
  fromEmployeeName: string | null;
  fromEmployeeEmail: string | null;
  toEmployeeName: string | null;
  toEmployeeEmail: string | null;
  changedByName: string;
  changedAt: string;
}

export interface AssetMaintenance {
  id: string;
  assetId: string;
  maintenanceDate: string;
  summary: string;
  details: string | null;
  laborCost?: string;
  totalCost?: string;
  costRecorded?: boolean;
  items?: AssetMaintenanceItem[];
  createdByName: string;
  createdAt: string;
  invoices: AssetFileMetadata[];
}

export interface AssetMaintenanceItem {
  id: string;
  maintenanceId: string;
  catalogItemId: string | null;
  itemName: string;
  quantity: string;
  unitPrice: string;
  totalPrice: string;
  createdAt: string;
}

export interface MaintenanceCatalogItem {
  id: string;
  name: string;
  unitPrice: string;
  updatedAt: string;
  isActive?: boolean;
}

export interface MaintenanceCatalogResponse {
  items: MaintenanceCatalogItem[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export interface AssetMaintenanceCostHistory {
  kpis: {
    totalCost: string;
    recordCount: number;
    costedRecordCount: number;
    averageCost: string;
  };
  trend: Array<{ period: string; cost: string }>;
  records: AssetMaintenance[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    pageCount: number;
  };
}

export interface AssetMaintenanceLogRecord {
  id: string;
  assetId: string;
  maintenanceDate: string;
  summary: string;
  details: string | null;
  createdByName: string;
  laborCost: string;
  totalCost: string;
  costRecorded: boolean;
  items: Array<Pick<AssetMaintenanceItem, "id" | "catalogItemId" | "itemName" | "quantity" | "unitPrice" | "totalPrice">>;
  asset: {
    id: string;
    assetCode: string;
    serialNumber: string | null;
    manufacturerSerialNumber: string | null;
    modelName: string;
    branch: string | null;
    typeOption: { nameAr: string; nameEn: string } | null;
  };
}

export interface AssetMaintenanceLogResponse {
  records: AssetMaintenanceLogRecord[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    pageCount: number;
  };
}

export interface AssetFileMetadata {
  id: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  createdAt: string;
}

export interface AssetPhoto extends AssetFileMetadata {
  assetId: string;
  caption: string | null;
  location: string;
  department: string | null;
  employeeName: string | null;
  employeeEmail: string | null;
  uploadedByName: string;
}

export interface AssetMaintenanceReportAsset {
  id: string;
  assetCode: string;
  modelName: string;
  location: string;
  branch: string | null;
  department: string | null;
  employee: Pick<AssetEmployee, "id" | "name" | "email"> | null;
  maintenance: Array<Pick<AssetMaintenance, "id" | "assetId" | "maintenanceDate" | "summary" | "details" | "createdByName">>;
  locationHistory: Array<Pick<AssetLocationHistory,
    | "id"
    | "assetId"
    | "fromLocation"
    | "toLocation"
    | "fromDepartment"
    | "toDepartment"
    | "fromEmployeeName"
    | "fromEmployeeEmail"
    | "toEmployeeName"
    | "toEmployeeEmail"
    | "changedByName"
    | "changedAt"
  >>;
}

export interface AssetMaintenanceReportResponse {
  data: AssetMaintenanceReportAsset[];
  total: number;
  skip: number;
  take: number;
}

export interface AssetReport {
  totalAssets: number;
  assetsWithMaintenance: number;
  assetsWithoutMaintenance: number;
  totalMaintenanceRecords: number;
  frequentMaintenanceThreshold: number;
  frequentMaintenanceAssets: Array<{
    id: string;
    assetCode: string;
    type: AssetType;
    typeOption?: AssetTypeOption | null;
    modelName: string;
    location: string;
    branch: string | null;
    maintenanceCount: number;
    lastMaintenanceDate: string | null;
  }>;
  recurringIssues: Array<{
    summary: string;
    count: number;
    assetCount: number;
  }>;
}

export interface WindowsAgent {
  id: string;
  computerName: string;
  primaryMac: string | null;
  ipAddresses: string[];
  loggedInUser: string | null;
  domain: string | null;
  osName: string | null;
  osVersion: string | null;
  agentVersion: string;
  updateStatus: string;
  updateTargetVersion: string | null;
  updateMessage: string | null;
  updateStatusAt: string | null;
  lastSeenAt: string;
  lastInventoryAt: string | null;
  scanStatus: "IDLE" | "QUEUED" | "SCANNING" | "COMPLETED" | "FAILED";
  scanMessage: string | null;
  scanStatusAt: string | null;
  scanRequestedAt: string | null;
  isEnabled: boolean;
  enrolledAt: string;
  online: boolean;
  enrollmentMethod?: "LEGACY" | "TOKEN";
  identityStatus?: "ACTIVE" | "PENDING_IDENTITY_RESOLUTION";
  identityConflictReason?: string | null;
  deviceId?: string | null;
  credentialRevokedAt?: string | null;
  credentialRotatedAt?: string | null;
  credentialRotationRequestedAt?: string | null;
  credentialRotationExpiresAt?: string | null;
  updatePaused?: boolean;
  pendingServerUrl?: string | null;
}

export interface WindowsAgentEnrollmentPolicy {
  automaticEnrollmentEnabled: boolean;
}


export interface WindowsAgentAnalyticsSummary {
  generatedAt: string;
  onlineWindowMinutes: number;
  inventoryWindowHours: number;
  total: number;
  enabled: number;
  online: number;
  offline: number;
  disabled: number;
  neverSynced: number;
  syncedWithin24Hours: number;
  scanStatuses: Array<{ status: string; count: number }>;
  recentAgents: Array<Pick<
    WindowsAgent,
    "id" | "computerName" | "agentVersion" | "lastSeenAt" | "lastInventoryAt" | "scanStatus" | "isEnabled" | "online"
  >>;
}

export interface WindowsAgentRelease {
  version: string | null;
  notes?: string;
  sha256?: string;
  publishedAt?: string;
  targetAll?: boolean;
  targetAgentIds?: string[];
  targets?: Array<{ id: string; computerName: string; approvedAt?: string | null }>;
}

export interface WindowsAgentStoredRelease {
  id: string;
  version: string;
  notes: string;
  fileName: string;
  publishedAt: string;
  sizeBytes: number;
  fileAvailable: boolean;
  sha256: string;
  isLatest: boolean;
}

export interface WindowsAgentReleaseList {
  data: WindowsAgentStoredRelease[];
  total: number;
  skip: number;
  take: number;
}

export const lookupsApi = {
  list: (kind?: LookupKind, includeInactive = false) =>
    api.get<LookupOption[]>("/lookups", {
      params: { ...(kind ? { kind } : {}), ...(includeInactive ? { includeInactive: true } : {}) },
    }),
  create: (kind: LookupKind, name: string) => api.post<LookupOption>("/lookups", { kind, name }),
  update: (id: string, input: { name?: string; isActive?: boolean }) =>
    api.patch<LookupOption>(`/lookups/${encodeURIComponent(id)}`, input),
  remove: (id: string) => api.delete(`/lookups/${encodeURIComponent(id)}`),
};

export const assetsApi = {
  types: () => api.get<AssetTypeOption[]>("/assets/types"),
  updateType: (id: string, input: {
    nameAr?: string;
    nameEn?: string;
    codePrefix?: string;
    isActive?: boolean;
  }) => api.patch<AssetTypeOption>(`/assets/types/${encodeURIComponent(id)}`, input),
  deleteType: (id: string) => api.delete(`/assets/types/${encodeURIComponent(id)}`),
  createType: (type: { nameAr: string; nameEn: string; codePrefix: string }) =>
    api.post<AssetTypeOption>("/assets/types", type),
  options: () =>
    api.get<{ branches: BranchOption[]; employees: AssetEmployee[] }>("/assets/options"),
  branches: (includeInactive = false) =>
    api.get<BranchOption[]>("/assets/branches", {
      params: includeInactive ? { includeInactive: true } : {},
    }),
  list: (search = "") =>
    api.get<{ data: TrackedAsset[]; total: number }>("/assets", {
      params: search.trim() ? { search: search.trim() } : {},
    }),
  create: (asset: {
    type: AssetType;
    modelName: string;
    branch: string;
    department?: string;
    employeeId?: string;
    employeeName?: string;
    employeeEmail?: string;
  }) => api.post<TrackedAsset>("/assets", asset),
  detail: (id: string) => api.get<TrackedAsset>(`/assets/${id}`),
  delete: (id: string) => api.delete<{ id: string; assetCode: string; deleted: boolean }>(`/assets/${id}`),
  retire: (id: string, input: { reason: AssetRetirementReason; notes?: string }) =>
    api.post<TrackedAsset>(`/assets/${id}/retire`, input),
  restore: (id: string) => api.post<TrackedAsset>(`/assets/${id}/restore`),
  updateAssignment: (id: string, assignment: {
    branch: string;
    department?: string;
    employeeId?: string;
    employeeName?: string;
    employeeEmail?: string;
  }) => api.patch<TrackedAsset>(`/assets/${id}/location`, assignment),
  addMaintenance: (
    id: string,
    maintenance: {
      maintenanceDate?: string;
      summary: string;
      details?: string;
      laborCost?: number;
      items?: Array<{ catalogItemId?: string; itemName?: string; quantity: number; unitPrice?: number }>;
      files?: File[];
    },
  ) => {
    const form = new FormData();
    if (maintenance.maintenanceDate) form.append("maintenanceDate", maintenance.maintenanceDate);
    form.append("summary", maintenance.summary);
    if (maintenance.details) form.append("details", maintenance.details);
    if (maintenance.laborCost !== undefined) form.append("laborCost", String(maintenance.laborCost));
    if (maintenance.items?.length) form.append("items", JSON.stringify(maintenance.items));
    for (const file of maintenance.files ?? []) form.append("files", file);
    return api.post<AssetMaintenance>(`/assets/${id}/maintenance`, form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },
  updateMaintenance: (
    assetId: string,
    maintenanceId: string,
    input: { maintenanceDate?: string; summary?: string; details?: string | null },
  ) => api.patch<AssetMaintenance>(`/assets/${assetId}/maintenance/${maintenanceId}`, input),
  addPhoto: (id: string, file: File, caption?: string) => {
    const form = new FormData();
    form.append("file", file);
    if (caption?.trim()) form.append("caption", caption.trim());
    return api.post<AssetPhoto>(`/assets/${id}/photos`, form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },
  photo: (id: string, photoId: string) =>
    api.get<{ fileName: string; fileUrl: string; mimeType: string }>(`/assets/${id}/photos/${photoId}`),
  invoice: (id: string, maintenanceId: string, invoiceId: string) =>
    api.get<{ fileName: string; fileUrl: string; mimeType: string }>(
      `/assets/${id}/maintenance/${maintenanceId}/invoices/${invoiceId}`,
    ),
  maintenanceTimeline: (search = "") =>
    api.get<TrackedAsset[]>("/assets/maintenance", {
      params: search.trim() ? { search: search.trim() } : {},
    }),
  maintenanceReport: (search = "", skip = 0, take = 100) =>
    api.get<AssetMaintenanceReportResponse>("/assets/maintenance/report", {
      params: {
        ...(search.trim() ? { search: search.trim() } : {}),
        skip,
        take,
      },
    }),
  maintenanceCatalog: (params: {
    page?: number;
    pageSize?: number;
    search?: string;
    includeInactive?: boolean;
  } = {}) =>
    api.get<MaintenanceCatalogResponse>("/assets/maintenance-items", { params: compactParams(params) }),
  maintenanceLog: (params: AssetAnalyticsFilters & {
    page?: number;
    pageSize?: number;
    assetId?: string;
    itemName?: string;
    search?: string;
  }) => api.get<AssetMaintenanceLogResponse>("/assets/maintenance-log", { params: compactParams(params) }),
  exportMaintenanceLog: (params: AssetAnalyticsFilters & {
    assetId?: string;
    itemName?: string;
    search?: string;
  }) => api.get<Blob>("/assets/maintenance-log/export.csv", {
    params: compactParams(params),
    responseType: "blob",
  }),
  createMaintenanceCatalogItem: (input: { name: string; unitPrice: number }) =>
    api.post<MaintenanceCatalogItem>("/assets/maintenance-items", input),
  updateMaintenanceCatalogItem: (id: string, input: { name?: string; unitPrice?: number; isActive?: boolean }) =>
    api.patch<MaintenanceCatalogItem>(`/assets/maintenance-items/${id}`, input),
  maintenanceCostHistory: (
    id: string,
    params: { from?: string; to?: string; page?: number; pageSize?: number } = {},
  ) => api.get<AssetMaintenanceCostHistory>(`/assets/${id}/maintenance-costs`, { params: compactParams(params) }),
  report: () => api.get<AssetReport>("/assets/report"),
};

export const windowsAgentApi = {
  list: () => api.get<WindowsAgent[]>("/agent-management"),
  analytics: () => api.get<WindowsAgentAnalyticsSummary>("/agent-management/analytics"),
  requestInventoryScans: (agentIds?: string[]) =>
    api.post<{ queued: number; skipped: number; staggeredForMinutes: number }>("/agent-management/scans", {
      ...(agentIds ? { agentIds } : {}),
    }),
  configurationPasswordStatus: () =>
    api.get<{ configured: boolean }>("/agent-management/configuration-password/status"),
  enrollmentPolicy: () =>
    api.get<WindowsAgentEnrollmentPolicy>("/agent-management/enrollment-policy"),
  setEnrollmentPolicy: (automaticEnrollmentEnabled: boolean) =>
    api.put<WindowsAgentEnrollmentPolicy>("/agent-management/enrollment-policy", {
      automaticEnrollmentEnabled,
    }),
  setConfigurationPassword: (password: string, confirmation: string) =>
    api.put<{ configured: boolean }>("/agent-management/configuration-password", { password, confirmation }),
  setEnabled: (id: string, isEnabled: boolean, password: string) =>
    api.patch<{ id: string; isEnabled: boolean }>(`/agent-management/${id}/enabled`, { isEnabled, password }),
  requestCredentialRotation: (id: string, password: string, reason?: string) =>
    api.post<{
      id: string;
      computerName: string;
      rotationRequestedAt: string;
      rotationExpiresAt: string;
      delivery: string;
    }>(`/agent-management/${id}/credential/rotation`, { password, ...(reason ? { reason } : {}) }),
  revokeCredential: (id: string, password: string, reason?: string) =>
    api.post<{ id: string; computerName: string; credentialRevokedAt: string; recovery: string }>(
      `/agent-management/${id}/credential/revoke`,
      { password, ...(reason ? { reason } : {}) },
    ),
  requestUpdateCheck: (id: string, password: string) =>
    api.post<{ id: string; updateCheckRequestedAt: string }>(`/agent-management/${id}/update-check`, {
      password,
    }),
  setUpdatePaused: (id: string, paused: boolean, password: string) =>
    api.post<{ id: string; updatePaused: boolean }>(`/agent-management/${id}/update-paused`, {
      paused,
      password,
    }),
  setServerUrl: (id: string, serverUrl: string, password: string) =>
    api.post<{ id: string; pendingServerUrl: string; pendingServerUrlSetAt: string }>(
      `/agent-management/${id}/server-url`,
      { serverUrl, password },
    ),
  delete: (id: string, password: string) =>
    api.post<{ id: string; isDeleted: boolean }>(`/agent-management/${id}/delete`, { password }),
  latestRelease: () => api.get<WindowsAgentRelease>("/agent-management/releases/latest"),
  releases: (skip = 0, take = 25) =>
    api.get<WindowsAgentReleaseList>("/agent-management/releases", { params: { skip, take } }),
  deleteRelease: (version: string, password: string) =>
    api.delete<{ version: string; deleted: boolean; fileRemoved: boolean }>(
      `/agent-management/releases/${encodeURIComponent(version)}`,
      { data: { password } },
    ),
  startTargetedUpdate: (version: string, agentId: string) =>
    api.post<{ id: string; updateStatus: string; updateTargetVersion: string }>(
      `/agent-management/releases/${encodeURIComponent(version)}/targets/${encodeURIComponent(agentId)}/start`,
    ),
  publishRelease: async (input: {
    packageFile: File;
    signatureFile: File;
    version: string;
    notes?: string;
    password: string;
    targetAll: boolean;
    targetAgentIds: string[];
    onUploadProgress?: (progress: { loaded: number; total: number | null }) => void;
  }) => {
    const form = new FormData();
    form.append("package", input.packageFile);
    form.append("version", input.version);
    form.append("notes", input.notes ?? "");
    form.append("signature", await input.signatureFile.text());
    form.append("password", input.password);
    form.append("targetAll", String(input.targetAll));
    form.append("targetAgentIds", JSON.stringify(input.targetAgentIds));
    return api.post<WindowsAgentRelease>("/agent-management/releases", form, {
      headers: { "Content-Type": "multipart/form-data" },
      onUploadProgress: (event) => {
        input.onUploadProgress?.({
          loaded: event.loaded,
          total: event.total ?? null,
        });
      },
    });
  },
};

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  skip: number;
  take: number;
}

export interface PendingIdentityAgent {
  id: string;
  installId: string;
  computerName: string;
  primaryMac: string | null;
  macAddresses: string[];
  physicalMacAddresses: string[];
  biosSerial: string | null;
  ipAddresses: string[];
  agentVersion: string;
  identityStatus: string;
  identityConflictReason: string | null;
  identityProofAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  scanStatus: string;
  awaitingAgentCheckIn: boolean;
  associatedDevices: Array<{
    id: string;
    computerName: string;
    linkedAsset: { id: string; assetCode: string } | null;
  }>;
}

export interface IdentityCandidateAgent {
  id: string;
  installId: string;
  computerName: string;
  agentVersion: string;
  lastSeenAt: string;
  enrolledAt: string;
  isEnabled: boolean;
  isDeleted: boolean;
  identityStatus: string;
  online: boolean;
}

export interface IdentityResolutionCandidate {
  deviceId: string;
  deviceName: string;
  biosSerial: string | null;
  macAddresses: string[];
  linkedAsset: {
    id: string;
    assetCode: string;
    modelName: string;
    serialNumber: string | null;
    manufacturerSerialNumber: string | null;
  } | null;
  assetNumber: string | null;
  currentAgent: IdentityCandidateAgent | null;
  agentHistory: IdentityCandidateAgent[];
  lastSeenAt: string;
}

export interface IdentityResolutionHistoryItem {
  id: string;
  admin: { id: string; username: string; fullName: string } | null;
  pendingAgent: { id: string; installId: string; computerName: string; agentVersion: string } | null;
  selectedDevice: { id: string; computerName: string } | null;
  trackedAsset: { id: string; assetCode: string } | null;
  trackedAssetId: string | null;
  previousAgentIds: string[];
  hardwareIdentifiers: Record<string, unknown>;
  reason: string;
  resolutionResult: string;
  resolvedAt: string;
}

export interface ResolveIdentityInput {
  deviceId: string;
  installId: string;
  reason: string;
  confirmed: boolean;
}

export interface ResolveIdentityResult {
  status: "LINKED";
  resolutionId: string;
  resolvedAt: string;
  agentId: string;
  deviceId: string;
  trackedAssetId: string | null;
  previousAgentIds: string[];
}

export const deviceIdentityApi = {
  pending: (params: { search?: string; conflictReason?: string; skip?: number; take?: number } = {}) =>
    api.get<PaginatedResponse<PendingIdentityAgent>>("/agent-management/identity-resolution/pending", {
      params,
    }),
  candidates: (params: { search?: string; skip?: number; take?: number } = {}) =>
    api.get<PaginatedResponse<IdentityResolutionCandidate>>(
      "/agent-management/identity-resolution/candidates",
      { params },
    ),
  history: (params: { search?: string; skip?: number; take?: number } = {}) =>
    api.get<PaginatedResponse<IdentityResolutionHistoryItem>>(
      "/agent-management/identity-resolution/history",
      { params },
    ),
  resolve: (agentId: string, input: ResolveIdentityInput) =>
    api.post<ResolveIdentityResult>(
      `/agent-management/identity-resolution/${encodeURIComponent(agentId)}/resolve`,
      input,
    ),
};

/** One logical volume of a device (linked to a disk or device-level). */
export interface StorageVolumeDto {
  id?: string;
  diskDriveId?: string | null;
  driveLetter?: string | null;
  volumeLabel?: string | null;
  fileSystem?: string | null;
  driveType?: string | null;
  /** LINKED | UNASSOCIATED | AMBIGUOUS (null = legacy row). */
  associationStatus?: string | null;
  /** Disk numbers that claim this volume (ambiguous/shared volumes). */
  associatedDiskNumbers?: number[] | null;
  capacityBytes?: number | null;
  freeBytes?: number | null;
}

export interface ExportDevice {
  id: string;
  computerName: string;
  ipAddresses: string[];
  domain: string | null;
  branch: string | null;
  osName: string | null;
  osVersion: string | null;
  osBuild: string | null;
  formFactor: "LAPTOP" | "PC" | "UNKNOWN" | null;
  lastSeenAt: string;
  cpu: {
    model: string;
    cores: number;
    threads: number;
    clockSpeedMhz: number;
    architecture: string;
  } | null;
  motherboard: {
    manufacturer: string;
    model: string;
    serialNumber: string | null;
  } | null;
  ramModules: Array<{ capacityGb: number; speedMhz: number; slot: string | null }>;
  disks: Array<{
    type: string;
    /** Legacy binary gibibytes (bytes / 1024^3). */
    totalSpaceGb: number;
    /** Legacy aggregate free space in binary gibibytes; null = unknown. */
    freeSpaceGb: number | null;
    physicalCapacityBytes?: number | null;
    /** PHYSICAL_DEVICE | OS_DISK | UNKNOWN */
    capacitySource?: string | null;
    /** ASSOCIATED | UNASSOCIATED */
    associationStatus?: string | null;
    model?: string | null;
    manufacturer?: string | null;
    serialNumber?: string | null;
    firmwareRevision?: string | null;
    storageInterface?: string | null;
    formFactor?: string | null;
    diskNumber?: number | null;
    volumes?: StorageVolumeDto[];
  }>;
  /** Volumes that could not be linked to exactly one disk. */
  storageVolumes?: StorageVolumeDto[];
  /** COMPLETE | PARTIAL | FAILED (null = never reported). */
  storageCollectionStatus?: string | null;
  components: Array<{
    id: string;
    category: string;
    name: string;
    manufacturer: string | null;
    model: string | null;
    sizeInches: number | null;
    details: string | null;
  }>;
}

export interface DeviceComponentInput {
  category: string;
  name: string;
  manufacturer?: string | null;
  model?: string | null;
  sizeInches?: number | null;
  details?: string | null;
  specifications?: Record<string, string>;
}

export type AssetAnalyticsStatus = "ASSIGNED" | "AVAILABLE" | "RETIRED";
export type AssetAnalyticsFilters = {
  from?: string; to?: string; type?: string; status?: AssetAnalyticsStatus | "";
  branch?: string; department?: string; employeeId?: string;
};
export type AssetAnalyticsTableParams = AssetAnalyticsFilters & {
  page?: number; pageSize?: number; search?: string; sortBy?: string; sortDir?: "asc" | "desc";
};
type AnalyticsCount = { count: number; percent: number };
type AnalyticsAssetItem = {
  id: string; assetCode: string; modelName: string | null; branch: string | null; location: string | null;
  department: string | null; serialNumber: string | null; createdAt: string; retiredAt: string | null;
  retirementReason: string | null;
  typeOption: { id: string; nameAr: string; nameEn: string; codePrefix: string } | null;
};
export type AssetAnalyticsSummary = {
  generatedAt: string;
  kpis: { total: number; assigned: AnalyticsCount; available: AnalyticsCount; retired: AnalyticsCount; maintainedLast30Days: AnalyticsCount };
  byCategory: Array<{ id: string; nameAr: string; nameEn: string; codePrefix: string; count: number; percent: number }>;
  byStatus: Array<{ key: AssetAnalyticsStatus; count: number; percent: number }>;
  byBranch: Array<{ name: string | null; count: number; percent: number }>;
  byDepartment: Array<{ name: string | null; count: number; percent: number }>;
  trend: Array<{ period: string; count: number }>;
  trendGroup: "month" | "year";
  age: { basis: "createdAt"; buckets: Array<{ key: "UNDER_1" | "1_TO_3" | "3_TO_5" | "OVER_5"; count: number; percent: number }> };
  insights: {
    unassigned: { count: number; items: AnalyticsAssetItem[] };
    withoutLocation: { count: number; items: AnalyticsAssetItem[] };
    withoutSerial: { count: number; items: AnalyticsAssetItem[] };
    duplicateSerials: { groups: number; capped: boolean; items: Array<{ serialNumber: string; count: number; assets: Array<{ id: string; assetCode: string; modelName: string | null; branch: string | null }> }> };
    recentlyAdded: { items: AnalyticsAssetItem[] };
    retired: { count: number; items: AnalyticsAssetItem[] };
    movements: { count: number; items: Array<{ id: string; assetId: string; fromLocation: string | null; toLocation: string; fromDepartment: string | null; toDepartment: string | null; fromEmployeeName: string | null; toEmployeeName: string | null; changedByName: string; changedAt: string; asset: { assetCode: string; modelName: string | null } }> };
    byEmployee: Array<{ employee: { id: string; name: string; email: string | null } | null; count: number }>;
  };
  filterOptions: { departments: string[] };
};
export type AssetAnalyticsRow = {
  id: string; assetCode: string; name: string | null; category: { id: string; nameAr: string; nameEn: string; codePrefix: string } | null;
  modelName: string | null; serialNumber: string | null; status: AssetAnalyticsStatus;
  employee: { id: string; name: string; email: string | null } | null; department: string | null; location: string | null;
  registeredAt: string; retiredAt: string | null;
};
export type AssetAnalyticsTable = { page: number; pageSize: number; total: number; pageCount: number; items: AssetAnalyticsRow[] };

const compactParams = (params: object) =>
  Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== ""));

export type AssetMaintenanceAnalytics = {
  generatedAt: string;
  frequentThreshold: number;
  kpis: { records: number; maintainedAssets: number; totalAssets: number; maintainedAssetsPercent: number; averagePerAsset: number; averageCost: string; frequentAssets: number; totalCost: string; costedRecords: number };
  trend: Array<{ period: string; count: number; cost: string }>;
  trendGroup: "month" | "year";
  byCategory: Array<{ id: string; nameAr: string; nameEn: string; count: number; percent: number; cost: string }>;
  byBranch: Array<{ name: string | null; count: number; percent: number; cost: string }>;
  recurringIssues: Array<{ summary: string; count: number; assetCount: number }>;
  topAssets: Array<{ assetId: string; count: number; lastMaintenanceDate: string; asset: { id: string; assetCode: string; modelName: string | null; branch: string | null } | null }>;
  topCostAssets: Array<{ assetId: string; count: number; totalCost: string; lastMaintenanceDate: string; asset: { id: string; assetCode: string; modelName: string | null; branch: string | null } | null }>;
  byItem: Array<{ itemName: string; occurrences: number; quantity: string; totalCost: string }>;
  periodComparison: { currentCost: string; previousCost: string; changeAmount: string; changePercent: string | null } | null;
  recent: Array<{ id: string; assetId: string; summary: string; maintenanceDate: string; createdByName: string; asset: { assetCode: string; modelName: string | null } | null }>;
};

export type MaintenanceCostTable<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
};

export type MaintenanceItemCostRow = {
  itemName: string;
  occurrences: number;
  quantity: string;
  totalCost: string;
};

export type MaintenanceAssetCostRow = {
  assetId: string;
  assetCode: string;
  modelName: string | null;
  branch: string | null;
  typeNameAr: string | null;
  typeNameEn: string | null;
  records: number;
  totalCost: string;
  lastMaintenanceDate: string;
};

export const assetAnalyticsApi = {
  maintenance: (params: AssetAnalyticsFilters & { trendGroup?: "month" | "year" }) =>
    api.get<AssetMaintenanceAnalytics>("/assets/analytics/maintenance", { params: compactParams(params) }),
  maintenanceItems: (params: AssetAnalyticsFilters & { page?: number; pageSize?: number; search?: string }) =>
    api.get<MaintenanceCostTable<MaintenanceItemCostRow>>("/assets/analytics/maintenance/items", { params: compactParams(params) }),
  maintenanceAssets: (params: AssetAnalyticsFilters & { page?: number; pageSize?: number; search?: string }) =>
    api.get<MaintenanceCostTable<MaintenanceAssetCostRow>>("/assets/analytics/maintenance/assets", { params: compactParams(params) }),
  summary: (params: AssetAnalyticsFilters & { trendGroup?: "month" | "year" }) =>
    api.get<AssetAnalyticsSummary>("/assets/analytics/summary", { params: compactParams(params) }),
  table: (params: AssetAnalyticsTableParams) =>
    api.get<AssetAnalyticsTable>("/assets/analytics/table", { params: compactParams(params) }),
  exportCsv: (params: AssetAnalyticsTableParams) =>
    api.get<Blob>("/assets/analytics/export", { params: compactParams(params), responseType: "blob" }),
};

// ---------------------------------------------------------------------------
// Software compliance
// ---------------------------------------------------------------------------

export type SoftwareComplianceState = "COMPLIANT" | "CRITICAL" | "ERROR" | "UNKNOWN" | "EXEMPT";
export type SoftwareCriticality = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type SoftwareVersionComparisonMode = "EXACT_VERSION" | "MINIMUM_VERSION";
export type SoftwareScopeMode = "ALL_DEVICES" | "SELECTED";
export type SoftwarePolicyStatusFilter = "ENABLED" | "DISABLED" | "ALL";
/** Inventory freshness of an evaluation result (derived from the backend reason). */
export type SoftwareComplianceFreshness = "FRESH" | "STALE" | "NEVER";

export interface SoftwareComplianceCounts {
  total: number;
  compliant: number;
  critical: number;
  outdated: number;
  unknown: number;
  exempt: number;
}

export interface SoftwarePolicySummary {
  id: string;
  name: string;
  publisher: string | null;
  category: string | null;
  approvedVersion: string | null;
  minimumVersion: string | null;
  comparisonMode: SoftwareVersionComparisonMode;
  criticality: SoftwareCriticality;
  isMandatory: boolean;
  isActive: boolean;
  scopeMode: SoftwareScopeMode;
  description: string | null;
  aliasCount: number;
  targetCount: number;
  exemptionCount: number;
  updatedAt: string;
  createdAt: string;
}

export interface SoftwareComplianceOverviewRow extends SoftwarePolicySummary {
  counts: SoftwareComplianceCounts;
  installedDevices: number;
  compliancePercent: number | null;
  evaluated: boolean;
}

export interface SoftwareCompliancePagination {
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
}

export interface SoftwareComplianceOverviewResponse {
  summary: {
    totalPolicies: number;
    activePolicies: number;
    disabledPolicies: number;
    scopeDeviceCount: number;
    evaluatedResults: number;
    compliantDevices: number;
    criticalDevices: number;
    updateRequiredDevices: number;
    unknownDevices: number;
    exemptDevices: number;
    compliancePercent: number | null;
    staleAfterHours: number;
    generatedAt: string;
  };
  categories: string[];
  data: SoftwareComplianceOverviewRow[];
  pagination: SoftwareCompliancePagination;
}

export interface SoftwarePolicyDetail {
  policy: SoftwarePolicySummary & {
    aliases: Array<{ id: string; name: string; publisher: string | null }>;
    branches: string[];
    devices: string[];
  };
  counts: SoftwareComplianceCounts;
  installedDevices: number;
  exemptedDevices: number;
  scopeDeviceCount: number;
  evaluated: boolean;
  compliancePercent: number | null;
  exemptions: Array<{
    id: string;
    deviceId: string;
    computerName: string;
    reason: string;
    expiresAt: string | null;
    createdAt: string;
  }>;
  staleAfterHours: number;
  generatedAt: string;
}

export interface SoftwarePolicyDeviceRow {
  deviceId: string;
  computerName: string;
  branch: string | null;
  state: SoftwareComplianceState;
  reason: string;
  installedVersion: string | null;
  approvedVersion: string | null;
  requiredVersion: string | null;
  lastInventoryAt: string | null;
}

export interface SoftwareComplianceReportRow {
  deviceId: string;
  computerName: string;
  serialNumber: string | null;
  branch: string | null;
  department: string | null;
  /** `null` unless the caller may view the device inventory assignment. */
  assignedUser: string | null;
  policyId: string;
  policyName: string;
  category: string | null;
  criticality: SoftwareCriticality;
  isMandatory: boolean;
  state: SoftwareComplianceState;
  reason: string;
  installedVersion: string | null;
  approvedVersion: string | null;
  requiredVersion: string | null;
  lastInventoryAt: string | null;
  freshness: SoftwareComplianceFreshness;
}

/** Server-side per-software rollup of the filtered report rows. */
export interface SoftwareComplianceBreakdownRow {
  policyId: string;
  name: string;
  approvedVersion: string | null;
  requiredVersion: string | null;
  criticality: SoftwareCriticality;
  isMandatory: boolean;
  compliant: number;
  outdated: number;
  missing: number;
  unknown: number;
  exempt: number;
  total: number;
}

export interface SoftwareComplianceReportResponse {
  data: SoftwareComplianceReportRow[];
  software: SoftwareComplianceBreakdownRow[];
  summary: SoftwareComplianceCounts & {
    compliancePercent: number | null;
    staleAfterHours: number;
    generatedAt: string;
  };
  pagination: SoftwareCompliancePagination;
}

export interface SoftwarePolicyHistoryRow {
  id: string;
  action: string;
  summary: string;
  changes: Record<string, { previous: unknown; next: unknown }> | null;
  actorId: string | null;
  actor: { id: string; fullName: string; username: string } | null;
  createdAt: string;
}

export interface SoftwareExemptionRow {
  id: string;
  deviceId: string;
  computerName: string;
  reason: string;
  expiresAt: string | null;
  createdAt: string;
  active?: boolean;
}

export interface SoftwareDeviceComplianceResponse {
  device: { id: string; computerName: string; branch: string | null; lastInventoryAt: string | null };
  summary: SoftwareComplianceCounts & {
    policyCount: number;
    compliancePercent: number | null;
    staleAfterHours: number;
  };
  results: Array<{
    policyId: string;
    softwareName: string;
    category: string | null;
    criticality: SoftwareCriticality;
    isMandatory: boolean;
    comparisonMode: SoftwareVersionComparisonMode;
    state: SoftwareComplianceState;
    reason: string;
    installedVersion: string | null;
    approvedVersion: string | null;
    requiredVersion: string | null;
    lastInventoryAt: string | null;
  }>;
  generatedAt: string;
}

/** Query parameters accepted by `GET /software-compliance/report` (and the CSV export). */
export interface SoftwareComplianceReportParams {
  policyId?: string;
  state?: SoftwareComplianceState;
  branch?: string;
  department?: string;
  device?: string;
  criticality?: SoftwareCriticality;
  freshness?: SoftwareComplianceFreshness;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface SoftwarePolicyInput {
  name: string;
  publisher?: string;
  category?: string;
  approvedVersion?: string;
  minimumVersion?: string;
  comparisonMode?: SoftwareVersionComparisonMode;
  criticality?: SoftwareCriticality;
  isMandatory?: boolean;
  scopeMode?: SoftwareScopeMode;
  scopeBranchNames?: string[];
  scopeDeviceIds?: string[];
  description?: string;
  isActive?: boolean;
  aliases?: Array<{ name: string; publisher?: string }>;
}

export const softwareComplianceApi = {
  overview: (params: {
    search?: string;
    category?: string;
    criticality?: SoftwareCriticality;
    status?: SoftwarePolicyStatusFilter;
    sortBy?: string;
    sortDir?: "asc" | "desc";
    page?: number;
    pageSize?: number;
  }) => api.get<SoftwareComplianceOverviewResponse>("/software-compliance/overview", { params: compactParams(params) }),
  policies: () =>
    api.get<Array<Pick<SoftwarePolicySummary, "id" | "name" | "publisher" | "category" | "approvedVersion" | "criticality" | "isActive" | "scopeMode">>>(
      "/software-compliance/policies",
    ),
  createPolicy: (input: SoftwarePolicyInput) => api.post<SoftwarePolicySummary>("/software-compliance/policies", input),
  updatePolicy: (id: string, input: Partial<SoftwarePolicyInput>) =>
    api.patch<SoftwarePolicySummary>(`/software-compliance/policies/${id}`, input),
  setPolicyStatus: (id: string, isActive: boolean) =>
    api.post<SoftwarePolicySummary>(`/software-compliance/policies/${id}/status`, { isActive }),
  policyDetail: (id: string) => api.get<SoftwarePolicyDetail>(`/software-compliance/policies/${id}`),
  policyDevices: (id: string, params: { state?: SoftwareComplianceState; search?: string; page?: number; pageSize?: number }) =>
    api.get<{ policy: SoftwarePolicySummary; data: SoftwarePolicyDeviceRow[]; pagination: SoftwareCompliancePagination; generatedAt: string }>(
      `/software-compliance/policies/${id}/devices`,
      { params: compactParams(params) },
    ),
  policyHistory: (id: string, params: { page?: number; pageSize?: number }) =>
    api.get<{ data: SoftwarePolicyHistoryRow[]; pagination: SoftwareCompliancePagination }>(
      `/software-compliance/policies/${id}/history`,
      { params: compactParams(params) },
    ),
  policyExemptions: (id: string, params: { page?: number; pageSize?: number }) =>
    api.get<{ data: SoftwareExemptionRow[]; pagination: SoftwareCompliancePagination }>(
      `/software-compliance/policies/${id}/exemptions`,
      { params: compactParams(params) },
    ),
  addExemption: (id: string, input: { deviceId: string; reason: string; expiresAt?: string }) =>
    api.post<SoftwareExemptionRow>(`/software-compliance/policies/${id}/exemptions`, input),
  removeExemption: (id: string, exemptionId: string) =>
    api.delete<{ id: string; removed: boolean }>(`/software-compliance/policies/${id}/exemptions/${exemptionId}`),
  device: (deviceId: string) =>
    api.get<SoftwareDeviceComplianceResponse>(`/software-compliance/devices/${deviceId}`),
  report: (params: SoftwareComplianceReportParams) =>
    api.get<SoftwareComplianceReportResponse>("/software-compliance/report", { params: compactParams(params) }),
  exportReport: (params: SoftwareComplianceReportParams) =>
    api.get<Blob>("/software-compliance/report/export.csv", { params: compactParams(params), responseType: "blob" }),
};


