-- Granular user permission overrides + report-section and inventory-scope keys.
-- Additive only. No RolePermission rows are created or changed, and no
-- UserPermissionOverride rows are seeded, so existing access is unchanged.
-- Effective legacy keys remain in the catalog for backward compatibility.

CREATE TYPE "UserPermissionOverrideEffect" AS ENUM ('ALLOW', 'DENY');

CREATE TABLE "UserPermissionOverride" (
    "userId" TEXT NOT NULL,
    "permissionId" TEXT NOT NULL,
    "effect" "UserPermissionOverrideEffect" NOT NULL,
    "assignedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserPermissionOverride_pkey" PRIMARY KEY ("userId", "permissionId"),
    CONSTRAINT "UserPermissionOverride_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AdminAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "UserPermissionOverride_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "Permission"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "UserPermissionOverride_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "AdminAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "UserPermissionOverride_permissionId_effect_idx" ON "UserPermissionOverride"("permissionId", "effect");
CREATE INDEX "UserPermissionOverride_userId_effect_idx" ON "UserPermissionOverride"("userId", "effect");

INSERT INTO "Permission" ("id", "key", "module", "action", "labelAr", "labelEn", "descriptionAr", "isSensitive", "sortOrder", "createdAt", "updatedAt")
VALUES
    (gen_random_uuid()::text, 'inventory.devices.view', 'inventory', 'devices_view', 'عرض الأجهزة ضمن النطاق', 'View devices in scope', 'اسم صريح لصلاحية عرض الأجهزة الحالية ضمن نطاق الفرع؛ مرادف متوافق مع inventory.view', false, 15, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'inventory.devices.view_all', 'inventory', 'devices_view_all', 'عرض جميع الأجهزة', 'View all devices', 'يتجاوز قيد فرع المستخدم في قوائم الأجهزة وتصديرها وتفاصيلها', true, 16, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'reports.overview.view', 'reports', 'overview_view', 'عرض نظرة عامة على التقارير', 'View reports overview', 'قسم النظرة العامة داخل مركز التقارير', false, 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'reports.assets.view', 'reports', 'assets_view', 'عرض تقارير الأصول', 'View asset reports', 'قسم تقارير الأصول داخل مركز التقارير', false, 30, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'reports.tickets.view', 'reports', 'tickets_view', 'عرض تقارير التذاكر', 'View ticket reports', 'قسم تقارير التذاكر داخل مركز التقارير', false, 40, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'reports.inventory.view', 'reports', 'inventory_view', 'عرض تقارير الجرد والوكلاء', 'View inventory and agent reports', 'قسم الجرد والوكلاء داخل مركز التقارير', false, 50, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'reports.activity.view', 'reports', 'activity_view', 'عرض تقارير النشاط والتدقيق', 'View activity reports', 'قسم النشاط والتدقيق داخل مركز التقارير', false, 60, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
