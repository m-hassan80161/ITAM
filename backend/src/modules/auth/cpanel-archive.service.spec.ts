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
    managedBranches: [], permissions: ["cpanel.view", "cpanel.manage"],
  };
  let createMany: jest.Mock;
  let findMany: jest.Mock;
  let create: jest.Mock;
  let findUnique: jest.Mock;
  let service: CpanelArchiveService;

  beforeEach(() => {
    createMany = jest.fn().mockResolvedValue({ count: 2 });
    findMany = jest.fn();
    create = jest.fn();
    findUnique = jest.fn();
    const prisma = { cpanelAccount: { createMany, findMany, create, findUnique } };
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
      { ...admin, role: UserRole.MANAGER, permissions: [] },
      ["it@example.com"],
    )).rejects.toBeInstanceOf(ForbiddenException);
    expect(createMany).not.toHaveBeenCalled();
  });

  it("searches registered assignment emails by prefix with a bounded result set", async () => {
    findMany.mockResolvedValue([{ username: "m.hassan@rowad-eg.com", displayName: "mohamed hassan" }]);

    await expect(service.searchAssignmentEmails(admin, "m")).resolves.toEqual([
      { username: "m.hassan@rowad-eg.com", displayName: "mohamed hassan" },
    ]);

    expect(findMany).toHaveBeenCalledWith({
      where: { username: { startsWith: "m", mode: "insensitive" } },
      select: { username: true, displayName: true },
      orderBy: { username: "asc" },
      take: 50,
    });
  });

  it("stores the display name when adding an email record", async () => {
    findUnique.mockResolvedValue(null);
    create.mockResolvedValue({
      username: "m.hassan@rowad-eg.com",
      displayName: "mohamed hassan",
    });

    await service.addAccount(admin, " M.Hassan@Rowad-EG.com ", " mohamed hassan ");

    expect(create).toHaveBeenCalledWith({
      data: {
        username: "m.hassan@rowad-eg.com",
        displayName: "mohamed hassan",
        domain: "rowad-eg.com",
        status: "MISSING",
      },
    });
  });
});
