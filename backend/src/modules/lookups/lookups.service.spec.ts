import { BadRequestException } from "@nestjs/common";
import { LookupKind, Prisma } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { LookupsService } from "./lookups.service";

describe("LookupsService", () => {
  it("normalizes a name and persists a centralized lookup", async () => {
    const create = jest.fn().mockResolvedValue({
      id: "department-1",
      kind: LookupKind.DEPARTMENT,
      name: "Information Technology",
      isActive: true,
    });
    const service = new LookupsService({
      lookupOption: { create },
    } as unknown as PrismaService);

    await service.create(LookupKind.DEPARTMENT, "  Information   Technology  ");

    expect(create).toHaveBeenCalledWith({
      data: {
        kind: LookupKind.DEPARTMENT,
        name: "Information Technology",
        normalizedName: "information technology",
      },
      select: { id: true, kind: true, name: true, isActive: true, updatedAt: true },
    });
  });

  it("reactivates an inactive duplicate instead of creating another record", async () => {
    const update = jest.fn().mockResolvedValue({
      id: "issue-1",
      kind: LookupKind.RECURRING_ISSUE,
      name: "Printer jam",
      isActive: true,
    });
    const service = new LookupsService({
      lookupOption: {
        create: jest.fn().mockRejectedValue(new Prisma.PrismaClientKnownRequestError(
          "Unique constraint failed",
          { code: "P2002", clientVersion: "5.22.0" },
        )),
        findUnique: jest.fn().mockResolvedValue({ id: "issue-1", isActive: false }),
        update,
      },
    } as unknown as PrismaService);

    await service.create(LookupKind.RECURRING_ISSUE, "Printer jam");

    expect(update).toHaveBeenCalledWith({
      where: { id: "issue-1" },
      data: { name: "Printer jam", isActive: true },
      select: { id: true, kind: true, name: true, isActive: true, updatedAt: true },
    });
  });

  it("rejects an active duplicate after a unique-key conflict", async () => {
    const service = new LookupsService({
      lookupOption: {
        create: jest.fn().mockRejectedValue(new Prisma.PrismaClientKnownRequestError(
          "Unique constraint failed",
          { code: "P2002", clientVersion: "5.22.0" },
        )),
        findUnique: jest.fn().mockResolvedValue({ id: "department-1", isActive: true }),
      },
    } as unknown as PrismaService);

    await expect(service.create(LookupKind.DEPARTMENT, "IT"))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it("deactivates without deleting the centralized lookup", async () => {
    const update = jest.fn().mockResolvedValue({});
    const service = new LookupsService({
      lookupOption: { update },
    } as unknown as PrismaService);

    await expect(service.remove("department-1")).resolves.toEqual({
      id: "department-1",
      isActive: false,
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: "department-1" },
      data: { isActive: false },
    });
  });
});
