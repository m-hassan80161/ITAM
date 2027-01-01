import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthenticatedUser } from "./authenticated-user";
import { CPANEL_CSV_MAX_BYTES, parseCpanelCsv } from "./cpanel-csv";
import { assertPermission } from "../permissions/permission-checks";

@Injectable()
export class CpanelArchiveService {
  constructor(private readonly prisma: PrismaService) {}

  async listAccounts(actor: AuthenticatedUser, prefix?: string, search?: string) {
    assertPermission(actor, "cpanel.view", "Only support staff can access cPanel Mails");
    const normalizedPrefix = prefix?.trim();
    const normalizedSearch = search?.trim();
    const where = normalizedSearch
      ? {
          OR: [
            { username: { contains: normalizedSearch, mode: "insensitive" as const } },
            { domain: { contains: normalizedSearch, mode: "insensitive" as const } },
            { hostingAccountUsername: { contains: normalizedSearch, mode: "insensitive" as const } },
          ],
        }
      : normalizedPrefix
      ? { username: { startsWith: normalizedPrefix, mode: "insensitive" as const } }
      : undefined;
    const [exactMatch, matches] = await Promise.all([
      normalizedPrefix && !normalizedSearch
        ? this.prisma.cpanelAccount.findFirst({
            where: { username: { equals: normalizedPrefix, mode: "insensitive" } },
            include: {
              itamAccount: {
                select: {
                  id: true,
                  username: true,
                  fullName: true,
                  role: true,
                  branch: true,
                  isActive: true,
                  authProvider: true,
                },
              },
            },
          })
        : Promise.resolve(null),
      this.prisma.cpanelAccount.findMany({
        where,
        ...(normalizedPrefix && !normalizedSearch ? { take: 20 } : {}),
        orderBy: [{ status: "asc" }, { username: "asc" }],
        include: {
          itamAccount: {
            select: {
              id: true,
              username: true,
              fullName: true,
              role: true,
              branch: true,
              isActive: true,
              authProvider: true,
            },
          },
        },
      }),
    ]);
    return exactMatch
      ? [exactMatch, ...matches.filter((account) => account.username !== exactMatch.username)]
      : matches;
  }

  async searchAssignmentEmails(actor: AuthenticatedUser, search?: string) {
    assertPermission(actor, "cpanel.view", "Only support staff can access cPanel Mails");
    const prefix = search?.trim();
    if (!prefix) return [];
    return this.prisma.cpanelAccount.findMany({
      where: { username: { startsWith: prefix, mode: "insensitive" } },
      select: { username: true, displayName: true },
      orderBy: { username: "asc" },
      take: 50,
    });
  }

  async addAccount(actor: AuthenticatedUser, email: string, displayName?: string) {
    assertPermission(actor, "cpanel.manage", "Only support staff can access cPanel Mails");
    const username = email.trim().toLowerCase();
    const existing = await this.prisma.cpanelAccount.findUnique({ where: { username } });
    if (existing) throw new ConflictException("This email is already in cPanel Mails");

    try {
      return await this.prisma.cpanelAccount.create({
        data: {
          username,
          displayName: displayName?.trim() || null,
          domain: username.slice(username.lastIndexOf("@") + 1),
          status: "MISSING",
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException("This email is already in cPanel Mails");
      }
      throw error;
    }
  }

  async importAccounts(actor: AuthenticatedUser, emails: string[]) {
    assertPermission(actor, "cpanel.manage", "Only support staff can access cPanel Mails");
    const normalizedEmails = emails.map((email) => email.trim().toLowerCase());
    const uniqueEmails = [...new Set(normalizedEmails)];
    const result = await this.prisma.cpanelAccount.createMany({
      data: uniqueEmails.map((username) => ({
        username,
        domain: username.slice(username.lastIndexOf("@") + 1),
        status: "MISSING" as const,
      })),
      skipDuplicates: true,
    });

    return {
      imported: result.count,
      skipped: emails.length - result.count,
    };
  }

  async importCsv(actor: AuthenticatedUser, file: { originalname: string; buffer: Buffer }) {
    assertPermission(actor, "cpanel.manage", "Only support staff can access cPanel Mails");
    if (!file.originalname.toLowerCase().endsWith(".csv")) {
      throw new BadRequestException("يجب اختيار ملف CSV.");
    }
    if (file.buffer.length > CPANEL_CSV_MAX_BYTES) {
      throw new BadRequestException("حجم ملف CSV يجب ألا يتجاوز 2 ميجابايت.");
    }
    const { entries, duplicates } = parseCpanelCsv(file.buffer);
    const values = Prisma.join(entries.map(({ email, displayName }) =>
      Prisma.sql`(${email}::text, ${displayName}::text)`));

    await this.prisma.$executeRaw`
      INSERT INTO "CpanelAccount"
        ("username", "displayName", "domain", "status", "isActive", "updatedAt")
      SELECT input.email, input.name, split_part(input.email, '@', 2),
        'MISSING'::"CpanelAccountStatus",
        EXISTS (
          SELECT 1 FROM "AdminAccount" AS account
          WHERE lower(account."username") = input.email
            AND account."role" = 'EMPLOYEE'::"UserRole"
            AND account."isActive" = true
        ), CURRENT_TIMESTAMP
      FROM (VALUES ${values}) AS input(email, name)
      ON CONFLICT ("username") DO UPDATE SET
        "displayName" = COALESCE(EXCLUDED."displayName", "CpanelAccount"."displayName"),
        "isActive" = EXCLUDED."isActive",
        "updatedAt" = CURRENT_TIMESTAMP
    `;
    return { processed: entries.length, duplicates };
  }

  async deleteAccount(actor: AuthenticatedUser, username: string) {
    assertPermission(actor, "cpanel.manage", "Only support staff can access cPanel Mails");
    const account = await this.prisma.cpanelAccount.findUnique({
      where: { username },
      select: { username: true },
    });
    if (!account) throw new NotFoundException("cPanel Mails record not found");
    await this.prisma.cpanelAccount.delete({ where: { username } });
    return { username: account.username };
  }


}
