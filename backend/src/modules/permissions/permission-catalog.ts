import { UserRole } from "@prisma/client";

export type PermissionModuleKey =
  | "dashboard" | "inventory" | "branches" | "assets" | "maintenance"
  | "tickets" | "knowledge" | "users" | "cpanel" | "agents" | "software"
  | "reports" | "logs" | "settings";

export interface PermissionDefinition {
  key: string; module: PermissionModuleKey; action: string;
  labelAr: string; labelEn: string; isSensitive: boolean; sortOrder: number;
}

export const PERMISSION_MODULES: Array<{ key: PermissionModuleKey; labelAr: string; labelEn: string }> = [
  { key: "dashboard", labelAr: "لوحة المتابعة", labelEn: "Dashboard" },
  { key: "inventory", labelAr: "جرد الأجهزة", labelEn: "Inventory" },
  { key: "branches", labelAr: "الفروع وقواعد الأجهزة", labelEn: "Branches & Rules" },
  { key: "assets", labelAr: "الأصول", labelEn: "Assets" },
  { key: "maintenance", labelAr: "الصيانة", labelEn: "Maintenance" },
  { key: "tickets", labelAr: "التذاكر", labelEn: "Tickets" },
  { key: "knowledge", labelAr: "قاعدة المعرفة", labelEn: "Knowledge Base" },
  { key: "users", labelAr: "المستخدمون", labelEn: "Users" },
  { key: "cpanel", labelAr: "سجلات cPanel", labelEn: "cPanel Records" },
  { key: "agents", labelAr: "وكلاء ويندوز", labelEn: "Windows Agents" },
  { key: "software", labelAr: "توافق البرامج", labelEn: "Software compliance" },
  { key: "reports", labelAr: "التقارير والتحليلات", labelEn: "Reports & Analytics" },
  { key: "logs", labelAr: "السجلات والتدقيق", labelEn: "Audit Logs" },
  { key: "settings", labelAr: "إعدادات النظام", labelEn: "System Settings" },
];

export const PERMISSION_CATALOG: PermissionDefinition[] = [
  { key: "dashboard.view", module: "dashboard", action: "view", labelAr: "عرض لوحة المتابعة", labelEn: "View dashboard", isSensitive: false, sortOrder: 10 },
  { key: "inventory.view", module: "inventory", action: "view", labelAr: "عرض جرد الأجهزة", labelEn: "View device inventory", isSensitive: false, sortOrder: 10 },
  { key: "inventory.devices.view", module: "inventory", action: "devices_view", labelAr: "عرض الأجهزة ضمن النطاق", labelEn: "View devices in scope", isSensitive: false, sortOrder: 15 },
  { key: "inventory.devices.view_all", module: "inventory", action: "devices_view_all", labelAr: "عرض جميع الأجهزة", labelEn: "View all devices", isSensitive: true, sortOrder: 16 },
  { key: "inventory.view_own", module: "inventory", action: "view_own", labelAr: "عرض أجهزتي ومعداتي", labelEn: "View my equipment", isSensitive: false, sortOrder: 20 },
  { key: "inventory.edit", module: "inventory", action: "edit", labelAr: "تعديل بيانات الجهاز", labelEn: "Edit device", isSensitive: false, sortOrder: 30 },
  { key: "inventory.delete", module: "inventory", action: "delete", labelAr: "حذف جهاز", labelEn: "Delete device", isSensitive: true, sortOrder: 40 },
  { key: "inventory.export", module: "inventory", action: "export", labelAr: "تصدير الجرد", labelEn: "Export inventory", isSensitive: false, sortOrder: 50 },
  { key: "inventory.manage_components", module: "inventory", action: "manage_components", labelAr: "إدارة مكونات الجهاز", labelEn: "Manage device components", isSensitive: false, sortOrder: 60 },
  { key: "inventory.assign", module: "inventory", action: "assign", labelAr: "إسناد الأجهزة للموظفين", labelEn: "Assign devices", isSensitive: false, sortOrder: 70 },
  { key: "inventory.manage_scans", module: "inventory", action: "manage_scans", labelAr: "طلب مسح الأجهزة", labelEn: "Request device scans", isSensitive: false, sortOrder: 80 },
  { key: "branches.manage", module: "branches", action: "manage", labelAr: "إدارة الفروع", labelEn: "Manage branches", isSensitive: true, sortOrder: 10 },
  { key: "branch_patterns.manage", module: "branches", action: "manage_patterns", labelAr: "إدارة قواعد مطابقة الأجهزة", labelEn: "Manage branch patterns", isSensitive: true, sortOrder: 20 },
  { key: "assets.view", module: "assets", action: "view", labelAr: "عرض سجل الأصول", labelEn: "View asset register", isSensitive: false, sortOrder: 10 },
  { key: "assets.create", module: "assets", action: "create", labelAr: "إضافة أصل", labelEn: "Create asset", isSensitive: false, sortOrder: 20 },
  { key: "assets.edit", module: "assets", action: "edit", labelAr: "تعديل الأصل والموقع", labelEn: "Edit asset and location", isSensitive: false, sortOrder: 30 },
  { key: "assets.delete", module: "assets", action: "delete", labelAr: "حذف أصل", labelEn: "Delete asset", isSensitive: true, sortOrder: 40 },
  { key: "assets.retire", module: "assets", action: "retire", labelAr: "استبعاد واستعادة الأصول", labelEn: "Retire / restore assets", isSensitive: true, sortOrder: 50 },
  { key: "assets.export", module: "assets", action: "export", labelAr: "تصدير الأصول", labelEn: "Export assets", isSensitive: false, sortOrder: 60 },
  { key: "assets.manage_photos", module: "assets", action: "manage_photos", labelAr: "إدارة صور الأصول", labelEn: "Manage asset photos", isSensitive: false, sortOrder: 70 },
  { key: "assets.manage_types", module: "assets", action: "manage_types", labelAr: "إدارة أنواع الأصول", labelEn: "Manage asset types", isSensitive: true, sortOrder: 80 },
  { key: "assets.analytics.view", module: "assets", action: "analytics_view", labelAr: "عرض تحليلات الأصول", labelEn: "View asset analytics", isSensitive: false, sortOrder: 90 },
  { key: "maintenance.view", module: "maintenance", action: "view", labelAr: "عرض الصيانات وسجلها", labelEn: "View maintenance", isSensitive: false, sortOrder: 10 },
  { key: "maintenance.create", module: "maintenance", action: "create", labelAr: "إضافة صيانة", labelEn: "Create maintenance", isSensitive: false, sortOrder: 20 },
  { key: "maintenance.edit", module: "maintenance", action: "edit", labelAr: "تعديل الصيانة والفواتير", labelEn: "Edit maintenance and invoices", isSensitive: false, sortOrder: 30 },
  { key: "maintenance.export", module: "maintenance", action: "export", labelAr: "تصدير تقارير الصيانة", labelEn: "Export maintenance reports", isSensitive: false, sortOrder: 40 },
  { key: "maintenance.manage_catalog", module: "maintenance", action: "manage_catalog", labelAr: "إدارة كتالوج الصيانة", labelEn: "Manage maintenance catalog", isSensitive: true, sortOrder: 50 },
  { key: "maintenance.costs.view", module: "maintenance", action: "costs_view", labelAr: "عرض تكاليف الصيانة", labelEn: "View maintenance costs", isSensitive: false, sortOrder: 60 },
  { key: "tickets.view", module: "tickets", action: "view", labelAr: "عرض التذاكر ضمن النطاق", labelEn: "View tickets in scope", isSensitive: false, sortOrder: 10 },
  { key: "tickets.view_all", module: "tickets", action: "view_all", labelAr: "عرض تذاكر جميع الفروع (كتالوج فقط)", labelEn: "View all-branch tickets (catalog only)", isSensitive: false, sortOrder: 15 },
  { key: "tickets.view_assigned", module: "tickets", action: "view_assigned", labelAr: "عرض التذاكر المسندة إليّ", labelEn: "View assigned tickets", isSensitive: false, sortOrder: 17 },
  { key: "tickets.create", module: "tickets", action: "create", labelAr: "إنشاء تذكرة", labelEn: "Create ticket", isSensitive: false, sortOrder: 20 },
  { key: "tickets.edit", module: "tickets", action: "edit", labelAr: "تعديل التذكرة وحالتها", labelEn: "Edit ticket and status", isSensitive: false, sortOrder: 30 },
  { key: "tickets.delete", module: "tickets", action: "delete", labelAr: "حذف/إغلاق التذكرة", labelEn: "Close/delete ticket", isSensitive: true, sortOrder: 40 },
  { key: "tickets.assign", module: "tickets", action: "assign", labelAr: "إسناد التذاكر واستلامها", labelEn: "Assign tickets", isSensitive: false, sortOrder: 50 },
  { key: "tickets.approve", module: "tickets", action: "approve", labelAr: "اعتماد تحويلات التذاكر بين الفروع", labelEn: "Approve ticket transfers", isSensitive: false, sortOrder: 60 },
  { key: "tickets.comment", module: "tickets", action: "comment", labelAr: "التعليق على التذاكر والمرفقات", labelEn: "Comment and attach", isSensitive: false, sortOrder: 70 },
  { key: "tickets.progress", module: "tickets", action: "progress", labelAr: "تحديثات التقدم الداخلية", labelEn: "Internal progress updates", isSensitive: false, sortOrder: 80 },
  { key: "tickets.export", module: "tickets", action: "export", labelAr: "تصدير بيانات التذاكر", labelEn: "Export tickets", isSensitive: false, sortOrder: 90 },
  { key: "tickets.analytics.view", module: "tickets", action: "analytics_view", labelAr: "عرض تحليلات التذاكر", labelEn: "View ticket analytics", isSensitive: false, sortOrder: 100 },
  { key: "tickets.analytics.export", module: "tickets", action: "analytics_export", labelAr: "تصدير تحليلات التذاكر", labelEn: "Export ticket analytics", isSensitive: false, sortOrder: 110 },
  { key: "tickets.sla.manage", module: "tickets", action: "sla_manage", labelAr: "إدارة سياسات SLA", labelEn: "Manage SLA policies", isSensitive: true, sortOrder: 120 },
  { key: "knowledge.view", module: "knowledge", action: "view", labelAr: "عرض قاعدة المعرفة", labelEn: "View knowledge base", isSensitive: false, sortOrder: 10 },
  { key: "knowledge.create", module: "knowledge", action: "create", labelAr: "إنشاء مقال", labelEn: "Create article", isSensitive: false, sortOrder: 20 },
  { key: "knowledge.edit", module: "knowledge", action: "edit", labelAr: "تعديل المقالات والمرفقات", labelEn: "Edit articles and attachments", isSensitive: false, sortOrder: 30 },
  { key: "knowledge.delete", module: "knowledge", action: "delete", labelAr: "حذف المقالات", labelEn: "Delete articles", isSensitive: true, sortOrder: 40 },
  { key: "users.view", module: "users", action: "view", labelAr: "عرض المستخدمين ضمن النطاق", labelEn: "View users in scope", isSensitive: false, sortOrder: 10 },
  { key: "users.create", module: "users", action: "create", labelAr: "إنشاء مستخدمين", labelEn: "Create users", isSensitive: true, sortOrder: 20 },
  { key: "users.edit", module: "users", action: "edit", labelAr: "تعديل المستخدمين وأدوارهم وحالتهم", labelEn: "Edit users, roles and status", isSensitive: true, sortOrder: 30 },
  { key: "users.delete", module: "users", action: "delete", labelAr: "تعطيل/حذف المستخدمين", labelEn: "Disable/delete users", isSensitive: true, sortOrder: 40 },
  { key: "users.manage_branches", module: "users", action: "manage_branches", labelAr: "إسناد فروع المسؤولين", labelEn: "Assign admin branches", isSensitive: true, sortOrder: 50 },
  { key: "cpanel.view", module: "cpanel", action: "view", labelAr: "عرض سجلات cPanel", labelEn: "View cPanel records", isSensitive: false, sortOrder: 10 },
  { key: "cpanel.manage", module: "cpanel", action: "manage", labelAr: "إضافة وحذف واستيراد سجلات cPanel", labelEn: "Manage cPanel records", isSensitive: true, sortOrder: 20 },
  { key: "agents.view", module: "agents", action: "view", labelAr: "عرض حالة الوكلاء", labelEn: "View agents", isSensitive: false, sortOrder: 10 },
  { key: "agents.analytics.view", module: "agents", action: "analytics_view", labelAr: "عرض تحليلات الوكلاء والتحديثات", labelEn: "View agent analytics", isSensitive: false, sortOrder: 20 },
  { key: "agents.manage", module: "agents", action: "manage", labelAr: "تفعيل/تعطيل/حذف الوكلاء وطلب المسح", labelEn: "Manage agents and scans", isSensitive: true, sortOrder: 30 },
  { key: "agents.releases.manage", module: "agents", action: "releases_manage", labelAr: "نشر وحذف إصدارات التحديث", labelEn: "Publish/delete releases", isSensitive: true, sortOrder: 40 },
  { key: "agents.config_password.manage", module: "agents", action: "config_password_manage", labelAr: "إدارة كلمة مرور إعدادات الوكلاء", labelEn: "Manage agent configuration password", isSensitive: true, sortOrder: 50 },
  { key: "agents.identity.resolve", module: "agents", action: "identity_resolve", labelAr: "حل هوية الوكلاء المعلقة", labelEn: "Resolve pending agent device identity", isSensitive: true, sortOrder: 60 },
  { key: "agents.enrollment.manage", module: "agents", action: "enrollment_manage", labelAr: "إدارة التسجيل التلقائي للوكلاء", labelEn: "Manage automatic agent enrollment", isSensitive: true, sortOrder: 70 },
  { key: "software.compliance.view", module: "software", action: "compliance_view", labelAr: "عرض توافق البرامج", labelEn: "View software compliance", isSensitive: false, sortOrder: 10 },
  { key: "software.compliance.export", module: "software", action: "compliance_export", labelAr: "تصدير تقارير توافق البرامج", labelEn: "Export software compliance reports", isSensitive: false, sortOrder: 20 },
  { key: "software.policies.create", module: "software", action: "policies_create", labelAr: "إنشاء سياسات البرامج", labelEn: "Create software policies", isSensitive: true, sortOrder: 30 },
  { key: "software.policies.update", module: "software", action: "policies_update", labelAr: "تعديل سياسات البرامج وإصداراتها", labelEn: "Update software policies and versions", isSensitive: true, sortOrder: 40 },
  { key: "software.policies.disable", module: "software", action: "policies_disable", labelAr: "تعطيل سياسات البرامج", labelEn: "Disable software policies", isSensitive: true, sortOrder: 50 },
  { key: "reports.view", module: "reports", action: "view", labelAr: "عرض مركز التقارير", labelEn: "View reports center", isSensitive: false, sortOrder: 10 },
  { key: "reports.overview.view", module: "reports", action: "overview_view", labelAr: "عرض نظرة عامة على التقارير", labelEn: "View reports overview", isSensitive: false, sortOrder: 20 },
  { key: "reports.assets.view", module: "reports", action: "assets_view", labelAr: "عرض تقارير الأصول", labelEn: "View asset reports", isSensitive: false, sortOrder: 30 },
  { key: "reports.tickets.view", module: "reports", action: "tickets_view", labelAr: "عرض تقارير التذاكر", labelEn: "View ticket reports", isSensitive: false, sortOrder: 40 },
  { key: "reports.inventory.view", module: "reports", action: "inventory_view", labelAr: "عرض تقارير الجرد والوكلاء", labelEn: "View inventory and agent reports", isSensitive: false, sortOrder: 50 },
  { key: "reports.activity.view", module: "reports", action: "activity_view", labelAr: "عرض تقارير النشاط والتدقيق", labelEn: "View activity reports", isSensitive: false, sortOrder: 60 },
  { key: "logs.view", module: "logs", action: "view", labelAr: "عرض سجلات التدقيق ضمن النطاق", labelEn: "View audit logs in scope", isSensitive: false, sortOrder: 10 },
  { key: "logs.analytics.view", module: "logs", action: "analytics_view", labelAr: "عرض تحليلات السجلات والتحديثات", labelEn: "View log analytics", isSensitive: false, sortOrder: 20 },
  { key: "lookups.view", module: "settings", action: "lookups_view", labelAr: "عرض القوائم المركزية", labelEn: "View lookup lists", isSensitive: false, sortOrder: 10 },
  { key: "lookups.manage", module: "settings", action: "lookups_manage", labelAr: "إدارة القوائم المركزية", labelEn: "Manage lookup lists", isSensitive: true, sortOrder: 20 },
  { key: "roles.permissions.manage", module: "settings", action: "permissions_manage", labelAr: "إدارة صلاحيات الأدوار", labelEn: "Manage role permissions", isSensitive: true, sortOrder: 30 },
];

export const PERMISSION_KEYS = PERMISSION_CATALOG.map((permission) => permission.key);
export const SUPER_ADMIN_PERMISSION_KEYS = [...PERMISSION_KEYS];

/**
 * Backward-compatible derivation for granular keys.
 *
 * Existing role assignments use the legacy keys. During evaluation, a new
 * granular key is effective when its legacy source is effective and the user
 * has no explicit override for that granular key. An explicit ALLOW/DENY on
 * the granular key always wins over derivation. No role rows are seeded for
 * the new keys, so merely deploying this catalog cannot widen access.
 *
 * Inventory: inventory.devices.view derives from inventory.view.
 * Reports: section keys derive from their pre-existing module analytics keys.
 * inventory.devices.view_all intentionally has NO legacy derivation.
 */
export const DERIVED_PERMISSION_SOURCES: Record<string, string[]> = {
  "inventory.devices.view": ["inventory.view"],
  "reports.overview.view": ["reports.view"],
  "reports.assets.view": ["assets.analytics.view"],
  "reports.tickets.view": ["tickets.analytics.view"],
  "reports.inventory.view": ["agents.analytics.view"],
  "reports.activity.view": ["logs.view"],
  "agents.identity.resolve": ["agents.manage"],
  "agents.enrollment.manage": ["agents.manage"],
};

export const REPORT_SECTION_PERMISSION_KEYS = [
  "reports.overview.view",
  "reports.assets.view",
  "reports.tickets.view",
  "reports.inventory.view",
  "reports.activity.view",
] as const;

export const DEFAULT_ROLE_PERMISSIONS: Record<string, string[]> = {
  [UserRole.EMPLOYEE]: [
    "dashboard.view", "tickets.view", "tickets.view_assigned", "tickets.create",
    "tickets.comment", "inventory.view_own", "lookups.view",
  ],
  [UserRole.ADMIN]: [
    "dashboard.view", "inventory.view", "inventory.view_own", "inventory.edit", "inventory.export",
    "inventory.manage_components", "inventory.assign", "inventory.manage_scans",
    "assets.view", "assets.create", "assets.edit", "assets.export", "assets.manage_photos",
    "assets.manage_types", "assets.analytics.view",
    "maintenance.view", "maintenance.create", "maintenance.edit", "maintenance.export",
    "maintenance.manage_catalog", "maintenance.costs.view",
    "tickets.view", "tickets.view_assigned", "tickets.create", "tickets.edit", "tickets.assign",
    "tickets.approve", "tickets.comment", "tickets.progress", "tickets.export",
    "knowledge.view", "knowledge.create", "knowledge.edit", "knowledge.delete",
    "users.view", "cpanel.view", "cpanel.manage",
    "agents.view", "agents.analytics.view", "agents.manage", "agents.releases.manage",
    "agents.config_password.manage", "agents.identity.resolve", "agents.enrollment.manage", "reports.view", "lookups.view", "lookups.manage",
    "software.compliance.view", "software.compliance.export", "software.policies.create",
    "software.policies.update", "software.policies.disable",
  ],
  [UserRole.MANAGER]: [
    "dashboard.view", "tickets.view", "tickets.view_all", "tickets.view_assigned", "tickets.create",
    "tickets.edit", "tickets.assign", "tickets.approve", "tickets.comment", "tickets.progress",
    "tickets.export", "tickets.analytics.view", "tickets.analytics.export", "tickets.sla.manage",
    "knowledge.view", "knowledge.create", "knowledge.edit", "knowledge.delete", "reports.view",
    "logs.view", "logs.analytics.view", "lookups.view", "users.view", "users.manage_branches",
  ],
};
