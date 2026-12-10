import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthenticatedUser } from "./authenticated-user";
import { CpanelArchiveService } from "./cpanel-archive.service";
import { parseCpanelCsv } from "./cpanel-csv";
import { AuthController } from "./auth.controller";
import { ROLES_KEY } from "./roles.decorator";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { RolesGuard } from "./roles.guard";

const admin: AuthenticatedUser = {
  id: "admin", username: "admin", fullName: "Admin", phone: null, department: null,
  role: UserRole.ADMIN, branch: null, managedBranches: [],
};

describe("cPanel CSV import", () => {
  it("parses UTF-8 names, quoted commas, duplicate emails, and different domains", () => {
    const csv = Buffer.from('\uFEFFالبريد الإلكتروني,اسم العرض\r\n Inactive@one.example ,"أحمد، علي"\r\nother@two.example,"Name, Two"\r\ninactive@one.example,\r\n');
    expect(parseCpanelCsv(csv)).toEqual({
      entries: [
        { email: "inactive@one.example", displayName: "أحمد، علي" },
        { email: "other@two.example", displayName: "Name, Two" },
      ],
      duplicates: 1,
    });
  });

  it.each([
    "email,name\nnot-an-email,Name",
    'email,name\na@example.com,"Unclosed',
    "email,name\n,Name",
    `email\n${Array(501).fill("a@example.com").join("\n")}`,
  ])("rejects malformed or oversized CSV before writing", async (content) => {
    const executeRaw = jest.fn();
    const service = new CpanelArchiveService({ $executeRaw: executeRaw } as unknown as PrismaService);
    await expect(service.importCsv(admin, { originalname: "accounts.csv", buffer: Buffer.from(content) }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("enforces roles before processing the file", async () => {
    const executeRaw = jest.fn();
    const service = new CpanelArchiveService({ $executeRaw: executeRaw } as unknown as PrismaService);
    await expect(service.importCsv(
      { ...admin, role: UserRole.EMPLOYEE },
      { originalname: "accounts.csv", buffer: Buffer.from("a@example.com") },
    )).rejects.toBeInstanceOf(ForbiddenException);
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("restricts the upload endpoint to administrator roles", () => {
    const handler = AuthController.prototype.importCpanelCsv;
    expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([UserRole.ADMIN, UserRole.SUPER_ADMIN]);
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(RolesGuard);
  });
});
