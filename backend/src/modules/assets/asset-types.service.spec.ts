import { BadRequestException } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AssetsService } from "./assets.service";

describe("AssetsService asset types", () => {
  const assetType = {
    id: "type-1",
    nameAr: "ماسح ضوئي",
    nameEn: "Scanner",
    normalizedNameAr: "ماسح ضوئي",
    normalizedNameEn: "scanner",
    codePrefix: "SCAN",
    isActive: true,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
  };
  let createType: jest.Mock;
  let findType: jest.Mock;
  let findBranch: jest.Mock;
  let upsertCounter: jest.Mock;
  let createAsset: jest.Mock;
  let service: AssetsService;

  beforeEach(() => {
    createType = jest.fn().mockResolvedValue(assetType);
    findType = jest.fn().mockResolvedValue({ id: assetType.id, codePrefix: assetType.codePrefix, isActive: true });
    findBranch = jest.fn().mockResolvedValue({ name: "Main branch", isActive: true });
    upsertCounter = jest.fn().mockResolvedValue({ lastNumber: 8 });
    createAsset = jest.fn().mockResolvedValue({ id: "asset-1", assetCode: "SCAN-000008" });
    const transaction = {
      assetTypeOption: { findUnique: findType },
      assetCodeCounter: { upsert: upsertCounter },
      trackedAsset: { create: createAsset },
    };
    const prisma = {
      assetTypeOption: { findMany: jest.fn(), create: createType },
      branch: { findUnique: findBranch },
      $transaction: jest.fn((callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    service = new AssetsService(prisma as unknown as PrismaService);
  });

  it("trims type names and normalizes its code prefix", async () => {
    await service.createAssetType({
      nameAr: " ماسح ضوئي ",
      nameEn: " Scanner ",
      codePrefix: "scan",
    });

    expect(createType).toHaveBeenCalledWith({
      data: {
        nameAr: "ماسح ضوئي",
        nameEn: "Scanner",
        normalizedNameAr: "ماسح ضوئي",
        normalizedNameEn: "scanner",
        codePrefix: "SCAN",
      },
      select: { id: true, nameAr: true, nameEn: true, codePrefix: true, isActive: true, createdAt: true },
    });
  });

  it("uses the configured prefix when generating asset codes", async () => {
    await service.create(
      {
        id: "admin-1",
        username: "admin",
        fullName: "Administrator",
        phone: null,
        department: null,
        role: UserRole.ADMIN,
        branch: "Main branch",
        managedBranches: [], permissions: [],
      },
      { type: assetType.id, modelName: "Scanner model", branch: "Main branch" },
    );

    expect(upsertCounter).toHaveBeenCalledWith({
      where: { type: assetType.id },
      create: { type: assetType.id, lastNumber: 1 },
      update: { lastNumber: { increment: 1 } },
    });
    expect(createAsset).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ assetCode: "SCAN-000008", type: assetType.id }),
    }));
  });

  it("rejects a type with a blank name", async () => {
    await expect(service.createAssetType({
      nameAr: " ",
      nameEn: "Scanner",
      codePrefix: "SCAN",
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(createType).not.toHaveBeenCalled();
  });
});
