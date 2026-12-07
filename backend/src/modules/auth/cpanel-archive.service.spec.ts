import { ForbiddenException } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthenticatedUser } from "./authenticated-user";
import { CpanelArchiveService } from "./cpanel-archive.service";

describe("CpanelArchiveService.importAccounts", () => {
  const admin: AuthenticatedUser = {
    id: "admin-id",
    username: "admin",
    fullName: "Admin",
    phone: null,
    department: null,
    role: UserRole.ADMIN,
    branch: null,
    managedBranches: [],
  };
  let createMany: jest.Mock;
  let service: CpanelArchiveService;

  beforeEach(() => {
    createMany = jest.fn().mockResolvedValue({ count: 2 });
    const prisma = { cpanelAccount: { createMany } };
    service = new CpanelArchiveService(prisma as unknown as PrismaService);
  });

  it("normalizes addresses, skips duplicates, and creates only registry entries", async () => {
    await expect(service.importAccounts(admin, [
      " IT@example.com ",
      "it@example.com",
      "help@Example.com",
    ])).resolves.toEqual({ imported: 2, skipped: 1 });

    expect(createMany).toHaveBeenCalledWith({
      data: [
        { username: "it@example.com", domain: "example.com", status: "MISSING" },
        { username: "help@example.com", domain: "example.com", status: "MISSING" },
      ],
      skipDuplicates: true,
    });
  });

  it("rejects users without cPanel administration access", async () => {
    await expect(service.importAccounts(
      { ...admin, role: UserRole.MANAGER },
      ["it@example.com"],
    )).rejects.toBeInstanceOf(ForbiddenException);
    expect(createMany).not.toHaveBeenCalled();
  });
});
