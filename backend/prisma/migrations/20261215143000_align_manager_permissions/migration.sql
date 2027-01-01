-- Align MANAGER defaults with capabilities the converted services now require.
-- Idempotent and additive only; no rows are deleted and no other role is touched.
INSERT INTO "RolePermission" ("role", "permissionId")
SELECT 'MANAGER'::"UserRole", p."id"
FROM "Permission" p
WHERE p."key" IN (
  'users.view',
  'users.manage_branches',
  'knowledge.edit',
  'knowledge.delete'
)
ON CONFLICT ("role", "permissionId") DO NOTHING;
