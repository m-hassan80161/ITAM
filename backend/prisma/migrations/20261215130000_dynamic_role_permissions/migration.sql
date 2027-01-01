-- CreateTable
CREATE TABLE "Permission" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "labelEn" TEXT NOT NULL,
    "descriptionAr" TEXT,
    "isSensitive" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Permission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RolePermission" (
    "role" "UserRole" NOT NULL,
    "permissionId" TEXT NOT NULL,
    "assignedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("role","permissionId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Permission_key_key" ON "Permission"("key");

-- CreateIndex
CREATE INDEX "Permission_module_sortOrder_idx" ON "Permission"("module", "sortOrder");

-- CreateIndex
CREATE INDEX "RolePermission_permissionId_idx" ON "RolePermission"("permissionId");

-- CreateIndex
CREATE INDEX "RolePermission_role_idx" ON "RolePermission"("role");

-- AddForeignKey
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "Permission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "AdminAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Seed permission catalog (idempotent, generated from permission-catalog.ts)
INSERT INTO "Permission" ("id", "key", "module", "action", "labelAr", "labelEn", "isSensitive", "sortOrder", "createdAt", "updatedAt")
VALUES
(gen_random_uuid()::text, 'dashboard.view', 'dashboard', 'view', 'عرض لوحة المتابعة', 'View dashboard', false, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'inventory.view', 'inventory', 'view', 'عرض جرد الأجهزة', 'View device inventory', false, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'inventory.view_own', 'inventory', 'view_own', 'عرض أجهزتي ومعداتي', 'View my equipment', false, 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'inventory.edit', 'inventory', 'edit', 'تعديل بيانات الجهاز', 'Edit device', false, 30, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'inventory.delete', 'inventory', 'delete', 'حذف جهاز', 'Delete device', true, 40, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'inventory.export', 'inventory', 'export', 'تصدير الجرد', 'Export inventory', false, 50, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'inventory.manage_components', 'inventory', 'manage_components', 'إدارة مكونات الجهاز', 'Manage device components', false, 60, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'inventory.assign', 'inventory', 'assign', 'إسناد الأجهزة للموظفين', 'Assign devices', false, 70, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'inventory.manage_scans', 'inventory', 'manage_scans', 'طلب مسح الأجهزة', 'Request device scans', false, 80, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'branches.manage', 'branches', 'manage', 'إدارة الفروع', 'Manage branches', true, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'branch_patterns.manage', 'branches', 'manage_patterns', 'إدارة قواعد مطابقة الأجهزة', 'Manage branch patterns', true, 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'assets.view', 'assets', 'view', 'عرض سجل الأصول', 'View asset register', false, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'assets.create', 'assets', 'create', 'إضافة أصل', 'Create asset', false, 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'assets.edit', 'assets', 'edit', 'تعديل الأصل والموقع', 'Edit asset and location', false, 30, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'assets.delete', 'assets', 'delete', 'حذف أصل', 'Delete asset', true, 40, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'assets.retire', 'assets', 'retire', 'استبعاد واستعادة الأصول', 'Retire / restore assets', true, 50, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'assets.export', 'assets', 'export', 'تصدير الأصول', 'Export assets', false, 60, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'assets.manage_photos', 'assets', 'manage_photos', 'إدارة صور الأصول', 'Manage asset photos', false, 70, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'assets.manage_types', 'assets', 'manage_types', 'إدارة أنواع الأصول', 'Manage asset types', true, 80, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'assets.analytics.view', 'assets', 'analytics_view', 'عرض تحليلات الأصول', 'View asset analytics', false, 90, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'maintenance.view', 'maintenance', 'view', 'عرض الصيانات وسجلها', 'View maintenance', false, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'maintenance.create', 'maintenance', 'create', 'إضافة صيانة', 'Create maintenance', false, 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'maintenance.edit', 'maintenance', 'edit', 'تعديل الصيانة والفواتير', 'Edit maintenance and invoices', false, 30, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'maintenance.export', 'maintenance', 'export', 'تصدير تقارير الصيانة', 'Export maintenance reports', false, 40, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'maintenance.manage_catalog', 'maintenance', 'manage_catalog', 'إدارة كتالوج الصيانة', 'Manage maintenance catalog', true, 50, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'maintenance.costs.view', 'maintenance', 'costs_view', 'عرض تكاليف الصيانة', 'View maintenance costs', false, 60, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'tickets.view', 'tickets', 'view', 'عرض التذاكر ضمن النطاق', 'View tickets in scope', false, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'tickets.view_all', 'tickets', 'view_all', 'عرض تذاكر جميع الفروع (كتالوج فقط)', 'View all-branch tickets (catalog only)', false, 15, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'tickets.view_assigned', 'tickets', 'view_assigned', 'عرض التذاكر المسندة إليّ', 'View assigned tickets', false, 17, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'tickets.create', 'tickets', 'create', 'إنشاء تذكرة', 'Create ticket', false, 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'tickets.edit', 'tickets', 'edit', 'تعديل التذكرة وحالتها', 'Edit ticket and status', false, 30, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'tickets.delete', 'tickets', 'delete', 'حذف/إغلاق التذكرة', 'Close/delete ticket', true, 40, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'tickets.assign', 'tickets', 'assign', 'إسناد التذاكر واستلامها', 'Assign tickets', false, 50, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'tickets.approve', 'tickets', 'approve', 'اعتماد تحويلات التذاكر بين الفروع', 'Approve ticket transfers', false, 60, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'tickets.comment', 'tickets', 'comment', 'التعليق على التذاكر والمرفقات', 'Comment and attach', false, 70, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'tickets.progress', 'tickets', 'progress', 'تحديثات التقدم الداخلية', 'Internal progress updates', false, 80, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'tickets.export', 'tickets', 'export', 'تصدير بيانات التذاكر', 'Export tickets', false, 90, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'tickets.analytics.view', 'tickets', 'analytics_view', 'عرض تحليلات التذاكر', 'View ticket analytics', false, 100, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'tickets.analytics.export', 'tickets', 'analytics_export', 'تصدير تحليلات التذاكر', 'Export ticket analytics', false, 110, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'tickets.sla.manage', 'tickets', 'sla_manage', 'إدارة سياسات SLA', 'Manage SLA policies', true, 120, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'knowledge.view', 'knowledge', 'view', 'عرض قاعدة المعرفة', 'View knowledge base', false, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'knowledge.create', 'knowledge', 'create', 'إنشاء مقال', 'Create article', false, 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'knowledge.edit', 'knowledge', 'edit', 'تعديل المقالات والمرفقات', 'Edit articles and attachments', false, 30, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'knowledge.delete', 'knowledge', 'delete', 'حذف المقالات', 'Delete articles', true, 40, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'users.view', 'users', 'view', 'عرض المستخدمين ضمن النطاق', 'View users in scope', false, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'users.create', 'users', 'create', 'إنشاء مستخدمين', 'Create users', true, 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'users.edit', 'users', 'edit', 'تعديل المستخدمين وأدوارهم وحالتهم', 'Edit users, roles and status', true, 30, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'users.delete', 'users', 'delete', 'تعطيل/حذف المستخدمين', 'Disable/delete users', true, 40, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'users.manage_branches', 'users', 'manage_branches', 'إسناد فروع المسؤولين', 'Assign admin branches', true, 50, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'cpanel.view', 'cpanel', 'view', 'عرض سجلات cPanel', 'View cPanel records', false, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'cpanel.manage', 'cpanel', 'manage', 'إضافة وحذف واستيراد سجلات cPanel', 'Manage cPanel records', true, 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'agents.view', 'agents', 'view', 'عرض حالة الوكلاء', 'View agents', false, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'agents.analytics.view', 'agents', 'analytics_view', 'عرض تحليلات الوكلاء والتحديثات', 'View agent analytics', false, 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'agents.manage', 'agents', 'manage', 'تفعيل/تعطيل/حذف الوكلاء وطلب المسح', 'Manage agents and scans', true, 30, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'agents.releases.manage', 'agents', 'releases_manage', 'نشر وحذف إصدارات التحديث', 'Publish/delete releases', true, 40, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'agents.config_password.manage', 'agents', 'config_password_manage', 'إدارة كلمة مرور إعدادات الوكلاء', 'Manage agent configuration password', true, 50, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'reports.view', 'reports', 'view', 'عرض مركز التقارير', 'View reports center', false, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'logs.view', 'logs', 'view', 'عرض سجلات التدقيق ضمن النطاق', 'View audit logs in scope', false, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'logs.analytics.view', 'logs', 'analytics_view', 'عرض تحليلات السجلات والتحديثات', 'View log analytics', false, 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'lookups.view', 'settings', 'lookups_view', 'عرض القوائم المركزية', 'View lookup lists', false, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'lookups.manage', 'settings', 'lookups_manage', 'إدارة القوائم المركزية', 'Manage lookup lists', true, 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'roles.permissions.manage', 'settings', 'permissions_manage', 'إدارة صلاحيات الأدوار', 'Manage role permissions', true, 30, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

-- Seed default assignments for EMPLOYEE (additive only)
INSERT INTO "RolePermission" ("role", "permissionId")
SELECT 'EMPLOYEE'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'dashboard.view' UNION ALL SELECT 'EMPLOYEE'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.view' UNION ALL SELECT 'EMPLOYEE'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.view_assigned' UNION ALL SELECT 'EMPLOYEE'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.create' UNION ALL SELECT 'EMPLOYEE'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.comment' UNION ALL SELECT 'EMPLOYEE'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'inventory.view_own' UNION ALL SELECT 'EMPLOYEE'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'lookups.view'
ON CONFLICT ("role", "permissionId") DO NOTHING;

-- Seed default assignments for ADMIN (additive only)
INSERT INTO "RolePermission" ("role", "permissionId")
SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'dashboard.view' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'inventory.view' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'inventory.view_own' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'inventory.edit' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'inventory.export' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'inventory.manage_components' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'inventory.assign' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'inventory.manage_scans' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'assets.view' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'assets.create' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'assets.edit' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'assets.export' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'assets.manage_photos' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'assets.manage_types' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'maintenance.view' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'maintenance.create' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'maintenance.edit' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'maintenance.export' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'maintenance.manage_catalog' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.view' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.view_assigned' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.create' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.edit' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.assign' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.approve' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.comment' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.progress' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.export' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'knowledge.view' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'knowledge.create' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'knowledge.edit' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'knowledge.delete' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'users.view' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'cpanel.view' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'cpanel.manage' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'agents.view' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'agents.manage' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'reports.view' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'lookups.view' UNION ALL SELECT 'ADMIN'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'lookups.manage'
ON CONFLICT ("role", "permissionId") DO NOTHING;

-- Seed default assignments for MANAGER (additive only)
INSERT INTO "RolePermission" ("role", "permissionId")
SELECT 'MANAGER'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'dashboard.view' UNION ALL SELECT 'MANAGER'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.view' UNION ALL SELECT 'MANAGER'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.view_all' UNION ALL SELECT 'MANAGER'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.view_assigned' UNION ALL SELECT 'MANAGER'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.create' UNION ALL SELECT 'MANAGER'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.edit' UNION ALL SELECT 'MANAGER'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.assign' UNION ALL SELECT 'MANAGER'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.approve' UNION ALL SELECT 'MANAGER'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.comment' UNION ALL SELECT 'MANAGER'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.progress' UNION ALL SELECT 'MANAGER'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'tickets.export' UNION ALL SELECT 'MANAGER'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'knowledge.view' UNION ALL SELECT 'MANAGER'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'knowledge.create' UNION ALL SELECT 'MANAGER'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'knowledge.edit' UNION ALL SELECT 'MANAGER'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'reports.view' UNION ALL SELECT 'MANAGER'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'logs.view' UNION ALL SELECT 'MANAGER'::"UserRole", p."id" FROM "Permission" p WHERE p."key" = 'lookups.view'
ON CONFLICT ("role", "permissionId") DO NOTHING;
