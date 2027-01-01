import { randomUUID } from "crypto";
import { PrismaClient, UserRole } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthenticatedUser } from "./authenticated-user";
import { CpanelArchiveService } from "./cpanel-archive.service";

const describeDatabase = process.env.CPANEL_CSV_INTEGRATION_TEST === "1" ? describe : describe.skip;

describeDatabase("cPanel CSV import with PostgreSQL", () => {
  it("upserts active, inactive and unregistered users across domains without changing existing cPanel status", async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (!["postgres", "localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname)) {
      throw new Error("CSV integration test requires an explicitly local database host");
    }
    const prisma = new PrismaClient();
    const id = randomUUID();
    const inactive = `${id}@one.example`;
    const active = `${id}@two.example`;
    const absent = `${id}@three.example`;
    const actor: AuthenticatedUser = {
      id: "admin", username: "admin", fullName: "Admin", phone: null, department: null,
      role: UserRole.ADMIN, branch: null, managedBranches: [], permissions: [],
    };
    const rollback = new Error("rollback test transaction");
    try {
      await expect(prisma.$transaction(async (tx) => {
        await tx.adminAccount.createMany({ data: [
          { id: randomUUID(), username: inactive, role: "EMPLOYEE", isActive: false },
          { id: randomUUID(), username: active, role: "EMPLOYEE", isActive: true },
        ] });
        await tx.$executeRaw`
          INSERT INTO "CpanelAccount" ("username", "domain", "status", "displayName", "updatedAt")
          VALUES (${inactive}, 'one.example', 'ACTIVE', 'Old name', CURRENT_TIMESTAMP)
        `;
        const service = new CpanelArchiveService(tx as unknown as PrismaService);
        const file = Buffer.from(`email,display name\n${inactive},New name\n${active},Active\n${absent},Unregistered\n${absent},\n`);
        await expect(service.importCsv(actor, { originalname: "accounts.csv", buffer: file }))
          .resolves.toEqual({ processed: 3, duplicates: 1 });
        const rows = await tx.$queryRaw<Array<{ username: string; displayName: string | null; isActive: boolean; status: string }>>`
          SELECT "username", "displayName", "isActive", "status"::text
          FROM "CpanelAccount" WHERE "username" IN (${inactive}, ${active}, ${absent}) ORDER BY "username"
        `;
        expect(rows).toEqual(expect.arrayContaining([
          { username: inactive, displayName: "New name", isActive: false, status: "ACTIVE" },
          { username: active, displayName: "Active", isActive: true, status: "MISSING" },
          { username: absent, displayName: "Unregistered", isActive: false, status: "MISSING" },
        ]));
        expect(rows).toHaveLength(3);
        await service.importCsv(actor, {
          originalname: "accounts.csv",
          buffer: Buffer.from(`email\n${inactive}\n${absent}\n`),
        });
        const preserved = await tx.$queryRaw<Array<{ username: string; displayName: string | null; status: string }>>`
          SELECT "username", "displayName", "status"::text FROM "CpanelAccount"
          WHERE "username" IN (${inactive}, ${absent})
        `;
        expect(preserved).toEqual(expect.arrayContaining([
          { username: inactive, displayName: "New name", status: "ACTIVE" },
          { username: absent, displayName: "Unregistered", status: "MISSING" },
        ]));
        throw rollback;
      })).rejects.toBe(rollback);
    } finally {
      await prisma.$disconnect();
    }
  });
});
