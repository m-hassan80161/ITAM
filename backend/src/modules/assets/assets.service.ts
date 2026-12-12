import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { LookupKind, Prisma } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { CreateAssetDto } from "./dto/create-asset.dto";
import { CreateAssetMaintenanceDto } from "./dto/create-asset-maintenance.dto";
import { UpdateAssetAssignmentDto } from "./dto/update-asset-assignment.dto";
import { UpdateAssetMaintenanceDto } from "./dto/update-asset-maintenance.dto";
import { RetireAssetDto } from "./dto/retire-asset.dto";
import { CreateAssetTypeOptionDto } from "./dto/create-asset-type-option.dto";
import { UpdateAssetTypeOptionDto } from "./dto/update-asset-type-option.dto";
import { CreateMaintenanceCatalogItemDto } from "./dto/create-maintenance-catalog-item.dto";
import { UpdateMaintenanceCatalogItemDto } from "./dto/update-maintenance-catalog-item.dto";
import { MaintenanceCatalogQueryDto } from "./dto/maintenance-catalog-query.dto";
import { AssetMaintenanceHistoryQueryDto } from "./dto/asset-maintenance-history-query.dto";
import { createdAtRange } from "./analytics/asset-analytics.utils";

const ASSET_SEARCH_LIMIT = 100;
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const fileMetadataSelect = {
  id: true,
  fileName: true,
  mimeType: true,
  fileSize: true,
  createdAt: true,
} as const;

type UploadedAssetFile = {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
};

@Injectable()
export class AssetsService {
  constructor(private readonly prisma: PrismaService) {}

  async maintenanceCatalog(query: MaintenanceCatalogQueryDto) {
    const search = query.search?.trim();
    const where: Prisma.MaintenanceCatalogItemWhereInput = {
      ...(!query.includeInactive ? { isActive: true } : {}),
      ...(search ? { name: { contains: search, mode: "insensitive" } } : {}),
    };
    const pageSize = Math.min(100, Math.max(10, query.pageSize || 25));
    const page = Math.max(1, query.page || 1);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.maintenanceCatalogItem.findMany({
        where,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: { id: true, name: true, unitPrice: true, isActive: true, updatedAt: true },
      }),
      this.prisma.maintenanceCatalogItem.count({ where }),
    ]);
    return {
      items: items.map((item) => ({ ...item, unitPrice: item.unitPrice.toFixed(2) })),
      total,
      page,
      pageSize,
      pageCount: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async createMaintenanceCatalogItem(dto: CreateMaintenanceCatalogItemDto) {
    const name = this.normalizeMaintenanceItemName(dto.name);
    try {
      const item = await this.prisma.maintenanceCatalogItem.create({
        data: {
          name,
          normalizedName: this.maintenanceItemKey(name),
          unitPrice: new Prisma.Decimal(dto.unitPrice).toDecimalPlaces(2),
        },
        select: { id: true, name: true, unitPrice: true, isActive: true, updatedAt: true },
      });
      return { ...item, unitPrice: item.unitPrice.toFixed(2) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const existing = await this.prisma.maintenanceCatalogItem.findUnique({
          where: { normalizedName: this.maintenanceItemKey(name) },
          select: { id: true, isActive: true },
        });
        if (existing && !existing.isActive) {
          const restored = await this.prisma.maintenanceCatalogItem.update({
            where: { id: existing.id },
            data: { isActive: true },
            select: { id: true, name: true, unitPrice: true, updatedAt: true },
          });
          return { ...restored, unitPrice: restored.unitPrice.toFixed(2) };
        }
        throw new BadRequestException("This maintenance item already exists");
      }
      throw error;
    }
  }

  async updateMaintenanceCatalogItem(id: string, dto: UpdateMaintenanceCatalogItemDto) {
    const current = await this.prisma.maintenanceCatalogItem.findUnique({
      where: { id },
      select: { id: true, name: true, unitPrice: true, isActive: true },
    });
    if (!current) throw new NotFoundException("Maintenance catalog item not found");
    const name = dto.name === undefined ? current.name : this.normalizeMaintenanceItemName(dto.name);
    try {
      const item = await this.prisma.maintenanceCatalogItem.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name, normalizedName: this.maintenanceItemKey(name) } : {}),
          ...(dto.unitPrice !== undefined ? { unitPrice: new Prisma.Decimal(dto.unitPrice).toDecimalPlaces(2) } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
        select: { id: true, name: true, unitPrice: true, isActive: true, updatedAt: true },
      });
      return { ...item, unitPrice: item.unitPrice.toFixed(2) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new BadRequestException("This maintenance item already exists");
      }
      throw error;
    }
  }

  assetTypes() {
    return this.prisma.assetTypeOption.findMany({
      orderBy: [{ nameAr: "asc" }, { id: "asc" }],
      take: 500,
      select: { id: true, nameAr: true, nameEn: true, codePrefix: true, isActive: true, createdAt: true },
    });
  }

  async createAssetType(dto: CreateAssetTypeOptionDto) {
    const nameAr = dto.nameAr.trim();
    const nameEn = dto.nameEn.trim();
    const codePrefix = dto.codePrefix.trim().toUpperCase();
    if (!nameAr || !nameEn) {
      throw new BadRequestException("Arabic and English type names are required");
    }
    const normalizedNameAr = this.assetTypeKey(nameAr);
    const normalizedNameEn = this.assetTypeKey(nameEn);

    try {
      return await this.prisma.assetTypeOption.create({
        data: {
          nameAr,
          nameEn,
          normalizedNameAr,
          normalizedNameEn,
          codePrefix,
        },
        select: { id: true, nameAr: true, nameEn: true, codePrefix: true, isActive: true, createdAt: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const [arabicMatch, englishMatch] = await Promise.all([
          this.prisma.assetTypeOption.findUnique({
            where: { normalizedNameAr },
            select: { id: true, isActive: true },
          }),
          this.prisma.assetTypeOption.findUnique({
            where: { normalizedNameEn },
            select: { id: true, isActive: true },
          }),
        ]);
        if (
          arabicMatch &&
          englishMatch?.id === arabicMatch.id &&
          !arabicMatch.isActive
        ) {
          return this.prisma.assetTypeOption.update({
            where: { id: arabicMatch.id },
            data: { nameAr, nameEn, codePrefix, isActive: true },
            select: { id: true, nameAr: true, nameEn: true, codePrefix: true, isActive: true, createdAt: true },
          });
        }
        throw new BadRequestException("The asset type name or code prefix is already in use");
      }
      throw error;
    }
  }

  async updateAssetType(id: string, dto: UpdateAssetTypeOptionDto) {
    const current = await this.prisma.assetTypeOption.findUnique({
      where: { id },
      select: { id: true, nameAr: true, nameEn: true, codePrefix: true, isActive: true },
    });
    if (!current) throw new NotFoundException("Asset type not found");
    try {
      const nameAr = dto.nameAr?.trim() ?? current.nameAr;
      const nameEn = dto.nameEn?.trim() ?? current.nameEn;
      const codePrefix = dto.codePrefix?.trim().toUpperCase() ?? current.codePrefix;
      return await this.prisma.assetTypeOption.update({
        where: { id },
        data: {
          ...(dto.nameAr !== undefined ? { nameAr, normalizedNameAr: this.assetTypeKey(nameAr) } : {}),
          ...(dto.nameEn !== undefined ? { nameEn, normalizedNameEn: this.assetTypeKey(nameEn) } : {}),
          ...(dto.codePrefix !== undefined ? { codePrefix } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
        select: { id: true, nameAr: true, nameEn: true, codePrefix: true, isActive: true, createdAt: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new BadRequestException("The asset type name or code prefix is already in use");
      }
      throw error;
    }
  }

  async deleteAssetType(id: string) {
    try {
      await this.prisma.assetTypeOption.update({
        where: { id },
        data: { isActive: false },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        throw new NotFoundException("Asset type not found");
      }
      throw error;
    }
    return { id, isActive: false };
  }

  async options() {
    const [branches, employees] = await this.prisma.$transaction([
      this.prisma.branch.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
        take: 500,
        select: { name: true },
      }),
      this.prisma.assetEmployee.findMany({
        orderBy: { name: "asc" },
        select: { id: true, name: true, email: true },
      }),
    ]);
    return { branches, employees };
  }

  branches(includeInactive = false) {
    return this.prisma.branch.findMany({
      where: includeInactive ? undefined : { isActive: true },
      orderBy: { name: "asc" },
      take: 500,
      select: { name: true, isActive: true },
    });
  }

  async list(search?: string) {
    const query = search?.trim();
    const where: Prisma.TrackedAssetWhereInput = query
      ? {
          OR: [
            { assetCode: { contains: query, mode: "insensitive" } },
            { modelName: { contains: query, mode: "insensitive" } },
            { serialNumber: { contains: query, mode: "insensitive" } },
            { manufacturerSerialNumber: { contains: query, mode: "insensitive" } },
            { location: { contains: query, mode: "insensitive" } },
            { branch: { contains: query, mode: "insensitive" } },
            { department: { contains: query, mode: "insensitive" } },
            { employee: { is: { name: { contains: query, mode: "insensitive" } } } },
            { employee: { is: { email: { contains: query, mode: "insensitive" } } } },
          ],
        }
      : {};

    const [data, total] = await this.prisma.$transaction([
      this.prisma.trackedAsset.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { assetCode: "asc" }],
        take: ASSET_SEARCH_LIMIT,
        select: {
          id: true,
          assetCode: true,
          type: true,
          typeOption: { select: { id: true, nameAr: true, nameEn: true, codePrefix: true } },
          modelName: true,
          serialNumber: true,
          manufacturerSerialNumber: true,
          location: true,
          branch: true,
          department: true,
          employee: { select: { id: true, name: true, email: true } },
          createdAt: true,
          updatedAt: true,
          retiredAt: true,
          retirementReason: true,
        },
      }),
      this.prisma.trackedAsset.count({ where }),
    ]);

    return { data, total };
  }

  async create(actor: AuthenticatedUser, dto: CreateAssetDto) {
    const modelName = dto.modelName.trim();
    const branch = dto.branch.trim();
    const department = dto.department?.trim() || null;
    if (!modelName || !branch) {
      throw new BadRequestException("Model and branch are required");
    }
    await this.requireBranch(branch);

    return this.prisma.$transaction(async (transaction) => {
      await this.requireDepartment(transaction, department);
      const typeOption = await transaction.assetTypeOption.findUnique({
        where: { id: dto.type },
        select: { id: true, codePrefix: true, isActive: true },
      });
      if (!typeOption?.isActive) throw new BadRequestException("Select an active asset type registered in the system");

      const counter = await transaction.assetCodeCounter.upsert({
        where: { type: dto.type },
        create: { type: dto.type, lastNumber: 1 },
        update: { lastNumber: { increment: 1 } },
      });
      const assetCode = `${typeOption.codePrefix}-${String(counter.lastNumber).padStart(6, "0")}`;
      const employee = await this.resolveEmployee(transaction, dto);

      return transaction.trackedAsset.create({
        data: {
          assetCode,
          type: dto.type,
          modelName,
          serialNumber: assetCode,
          location: branch,
          branch,
          department,
          employeeId: employee?.id,
          createdById: actor.id,
          createdByName: actor.fullName,
          locationHistory: {
            create: {
              toLocation: branch,
              toDepartment: department,
              toEmployeeName: employee?.name,
              toEmployeeEmail: employee?.email,
              changedById: actor.id,
              changedByName: actor.fullName,
            },
          },
        },
        include: this.detailInclude,
      });
    });
  }

  async detail(id: string) {
    const asset = await this.prisma.trackedAsset.findUnique({
      where: { id },
      include: this.detailInclude,
    });
    if (!asset) throw new NotFoundException("Asset not found");
    return asset;
  }

  async delete(id: string) {
    try {
      const asset = await this.prisma.trackedAsset.delete({
        where: { id },
        select: { id: true, assetCode: true },
      });
      return { id: asset.id, assetCode: asset.assetCode, deleted: true };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        throw new NotFoundException("Asset not found");
      }
      throw error;
    }
  }

  async updateAssignment(id: string, actor: AuthenticatedUser, dto: UpdateAssetAssignmentDto) {
    const branch = dto.branch.trim();
    const department = dto.department?.trim() || null;
    if (!branch) throw new BadRequestException("Branch is required");

    return this.prisma.$transaction(async (transaction) => {
      const asset = await transaction.trackedAsset.findUnique({
        where: { id },
        include: { employee: true },
      });
      if (!asset) throw new NotFoundException("Asset not found");
      if (asset.retiredAt) throw new BadRequestException("A retired asset cannot be reassigned; restore it first");
      if (branch !== asset.branch) await this.requireBranch(branch);
      if (department !== asset.department) await this.requireDepartment(transaction, department);
      const employee = await this.resolveEmployee(transaction, dto);
      if (
        asset.branch === branch &&
        asset.department === department &&
        asset.employeeId === (employee?.id ?? null)
      ) {
        throw new BadRequestException("The asset assignment has not changed");
      }

      await transaction.trackedAsset.update({
        where: { id },
        data: { location: branch, branch, department, employeeId: employee?.id ?? null },
      });
      await transaction.assetLocationHistory.create({
        data: {
          assetId: id,
          fromLocation: asset.branch ?? asset.location,
          toLocation: branch,
          fromDepartment: asset.department,
          toDepartment: department,
          fromEmployeeName: asset.employee?.name,
          fromEmployeeEmail: asset.employee?.email,
          toEmployeeName: employee?.name,
          toEmployeeEmail: employee?.email,
          changedById: actor.id,
          changedByName: actor.fullName,
        },
      });
      return transaction.trackedAsset.findUniqueOrThrow({
        where: { id },
        include: this.detailInclude,
      });
    });
  }

  async retire(id: string, actor: AuthenticatedUser, dto: RetireAssetDto) {
    return this.prisma.$transaction(async (transaction) => {
      const asset = await transaction.trackedAsset.findUnique({
        where: { id },
        include: { employee: true },
      });
      if (!asset) throw new NotFoundException("Asset not found");
      if (asset.retiredAt) throw new BadRequestException("The asset is already retired");

      await transaction.trackedAsset.update({
        where: { id },
        data: {
          retiredAt: new Date(),
          retirementReason: dto.reason,
          retirementNotes: dto.notes?.trim() || null,
          retiredById: actor.id,
          retiredByName: actor.fullName,
          employeeId: null,
        },
      });
      if (asset.employeeId) {
        await transaction.assetLocationHistory.create({
          data: {
            assetId: id,
            fromLocation: asset.branch ?? asset.location,
            toLocation: asset.branch ?? asset.location,
            fromDepartment: asset.department,
            toDepartment: asset.department,
            fromEmployeeName: asset.employee?.name,
            fromEmployeeEmail: asset.employee?.email,
            changedById: actor.id,
            changedByName: actor.fullName,
          },
        });
      }
      return transaction.trackedAsset.findUniqueOrThrow({ where: { id }, include: this.detailInclude });
    });
  }

  async restore(id: string) {
    const asset = await this.prisma.trackedAsset.findUnique({ where: { id }, select: { retiredAt: true } });
    if (!asset) throw new NotFoundException("Asset not found");
    if (!asset.retiredAt) throw new BadRequestException("The asset is not retired");
    return this.prisma.trackedAsset.update({
      where: { id },
      data: {
        retiredAt: null,
        retirementReason: null,
        retirementNotes: null,
        retiredById: null,
        retiredByName: null,
      },
      include: this.detailInclude,
    });
  }

  async addMaintenance(
    id: string,
    actor: AuthenticatedUser,
    dto: CreateAssetMaintenanceDto,
    files: UploadedAssetFile[],
  ) {
    const asset = await this.prisma.trackedAsset.findUnique({
      where: { id },
      select: { id: true, retiredAt: true },
    });
    if (!asset) throw new NotFoundException("Asset not found");
    if (asset.retiredAt) throw new BadRequestException("A retired asset cannot receive maintenance; restore it first");
    if (!dto.summary.trim()) throw new BadRequestException("Maintenance summary is required");

    const invoices = files.map((file) => {
      this.validateInvoice(file);
      return {
        fileName: this.safeFileName(file.originalname),
        fileData: `data:${file.mimetype};base64,${file.buffer.toString("base64")}`,
        mimeType: file.mimetype,
        fileSize: file.size,
      };
    });

    const items = dto.items ?? [];
    for (const item of items) {
      if (!item.catalogItemId && !item.itemName?.trim()) {
        throw new BadRequestException("Each maintenance item must have a catalog item or name");
      }
      if (!item.catalogItemId && item.unitPrice === undefined) {
        throw new BadRequestException("A unit price is required for a one-time maintenance item");
      }
      if (!Number.isFinite(item.quantity) || item.quantity <= 0 || Number(item.quantity.toFixed(3)) !== item.quantity) {
        throw new BadRequestException("Maintenance item quantity must be positive with up to three decimal places");
      }
      if (item.unitPrice !== undefined && (!Number.isFinite(item.unitPrice) || item.unitPrice < 0 || Number(item.unitPrice.toFixed(2)) !== item.unitPrice)) {
        throw new BadRequestException("Maintenance item unit price must be non-negative with up to two decimal places");
      }
    }
    if (dto.laborCost !== undefined && (!Number.isFinite(dto.laborCost) || dto.laborCost < 0 || Number(dto.laborCost.toFixed(2)) !== dto.laborCost)) {
      throw new BadRequestException("Labor cost must be non-negative with up to two decimal places");
    }
    if (new Set(items.flatMap((item) => item.catalogItemId ? [item.catalogItemId] : [])).size !== items.filter((item) => item.catalogItemId).length) {
      throw new BadRequestException("Maintenance items must not be repeated in one record");
    }

    return this.prisma.$transaction(async (transaction) => {
      const catalogIds = [...new Set(items.flatMap((item) => item.catalogItemId ? [item.catalogItemId] : []))];
      const catalogItems = catalogIds.length
        ? await transaction.maintenanceCatalogItem.findMany({
            where: { id: { in: catalogIds }, isActive: true },
            select: { id: true, name: true, normalizedName: true, unitPrice: true },
          })
        : [];
      if (catalogItems.length !== catalogIds.length) {
        throw new BadRequestException("A selected maintenance item is unavailable");
      }
      const catalogById = new Map(catalogItems.map((item) => [item.id, item]));
      const seenNames = new Set<string>();
      const lineData = items.map((item) => {
        const catalogItem = item.catalogItemId ? catalogById.get(item.catalogItemId) : null;
        const itemName = catalogItem?.name ?? this.normalizeMaintenanceItemName(item.itemName ?? "");
        const itemKey = catalogItem?.normalizedName ?? this.maintenanceItemKey(itemName);
        if (seenNames.has(itemKey)) {
          throw new BadRequestException("Maintenance items must not be repeated in one record");
        }
        seenNames.add(itemKey);
        const unitPrice = item.unitPrice === undefined
          ? catalogItem?.unitPrice
          : new Prisma.Decimal(item.unitPrice).toDecimalPlaces(2);
        if (unitPrice === undefined) throw new BadRequestException("A unit price is required for each maintenance item");
        const quantity = new Prisma.Decimal(item.quantity).toDecimalPlaces(3);
        const totalPrice = unitPrice.mul(quantity).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        return {
          catalogItemId: catalogItem?.id ?? null,
          itemName,
          quantity,
          unitPrice,
          totalPrice,
        };
      });
      const laborCost = new Prisma.Decimal(dto.laborCost ?? 0).toDecimalPlaces(2);
      const totalCost = lineData.reduce(
        (sum, item) => sum.plus(item.totalPrice),
        laborCost,
      ).toDecimalPlaces(2);

      return transaction.assetMaintenance.create({
        data: {
          assetId: id,
          maintenanceDate: dto.maintenanceDate ? new Date(dto.maintenanceDate) : new Date(),
          summary: dto.summary.trim(),
          details: dto.details?.trim() || null,
          laborCost,
          totalCost,
          costRecorded: items.length > 0 || dto.laborCost !== undefined,
          createdById: actor.id,
          createdByName: actor.fullName,
          invoices: { create: invoices },
          items: { create: lineData },
        },
        include: {
          invoices: { select: fileMetadataSelect },
          items: { orderBy: { id: "asc" } },
        },
      });
    });
  }

  async maintenanceCostHistory(assetId: string, query: AssetMaintenanceHistoryQueryDto) {
    const asset = await this.prisma.trackedAsset.findUnique({
      where: { id: assetId },
      select: { id: true },
    });
    if (!asset) throw new NotFoundException("Asset not found");

    const range = createdAtRange(query);
    const where: Prisma.AssetMaintenanceWhereInput = {
      assetId,
      ...(range ? { maintenanceDate: range } : {}),
    };
    const pageSize = Math.min(100, Math.max(10, query.pageSize || 15));
    const page = Math.max(1, query.page || 1);
    const [recordCount, costSummary, records, trend] = await Promise.all([
      this.prisma.assetMaintenance.count({ where }),
      this.prisma.assetMaintenance.aggregate({
        where: { ...where, costRecorded: true },
        _count: { _all: true },
        _sum: { totalCost: true },
        _avg: { totalCost: true },
      }),
      this.prisma.assetMaintenance.findMany({
        where,
        orderBy: [{ maintenanceDate: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          items: { orderBy: { id: "asc" } },
          invoices: { select: fileMetadataSelect },
        },
      }),
      this.prisma.$queryRaw<Array<{ period: Date; cost: Prisma.Decimal }>>(Prisma.sql`
        SELECT date_trunc('month', "maintenanceDate") AS period,
          COALESCE(SUM("totalCost"), 0)::numeric AS cost
        FROM "AssetMaintenance"
        WHERE "assetId" = ${assetId}
          AND "costRecorded" = true
          ${range?.gte ? Prisma.sql`AND "maintenanceDate" >= ${range.gte}` : Prisma.empty}
          ${range?.lte ? Prisma.sql`AND "maintenanceDate" <= ${range.lte}` : Prisma.empty}
        GROUP BY 1
        ORDER BY 1 ASC
      `),
    ]);
    const total = recordCount;
    return {
      kpis: {
        totalCost: costSummary._sum.totalCost?.toFixed(2) ?? "0.00",
        recordCount,
        costedRecordCount: costSummary._count._all,
        averageCost: costSummary._avg.totalCost?.toFixed(2) ?? "0.00",
      },
      trend: trend.map((row) => ({ period: row.period.toISOString(), cost: row.cost.toFixed(2) })),
      records,
      pagination: {
        page,
        pageSize,
        total,
        pageCount: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async updateMaintenance(assetId: string, maintenanceId: string, dto: UpdateAssetMaintenanceDto) {
    const maintenance = await this.prisma.assetMaintenance.findFirst({
      where: { id: maintenanceId, assetId },
      select: { id: true },
    });
    if (!maintenance) throw new NotFoundException("Asset maintenance record not found");
    const summary = dto.summary?.trim();
    if (dto.summary !== undefined && !summary) {
      throw new BadRequestException("Maintenance summary is required");
    }

    return this.prisma.assetMaintenance.update({
      where: { id: maintenanceId },
      data: {
        ...(dto.maintenanceDate ? { maintenanceDate: new Date(dto.maintenanceDate) } : {}),
        ...(summary !== undefined ? { summary } : {}),
        ...(dto.details !== undefined ? { details: dto.details?.trim() || null } : {}),
      },
      include: { invoices: { select: fileMetadataSelect } },
    });
  }

  async addPhoto(
    id: string,
    actor: AuthenticatedUser,
    file: UploadedAssetFile,
    caption?: string,
  ) {
    const asset = await this.prisma.trackedAsset.findUnique({
      where: { id },
      include: { employee: true },
    });
    if (!asset) throw new NotFoundException("Asset not found");
    this.validatePhoto(file);

    return this.prisma.assetPhoto.create({
      data: {
        assetId: id,
        fileName: this.safeFileName(file.originalname),
        fileData: `data:${file.mimetype};base64,${file.buffer.toString("base64")}`,
        mimeType: file.mimetype,
        fileSize: file.size,
        caption: caption?.trim().slice(0, 300) || null,
        location: asset.branch ?? asset.location,
        department: asset.department,
        employeeName: asset.employee?.name,
        employeeEmail: asset.employee?.email,
        uploadedByName: actor.fullName,
      },
      select: {
        ...fileMetadataSelect,
        assetId: true,
        caption: true,
        location: true,
        department: true,
        employeeName: true,
        employeeEmail: true,
        uploadedByName: true,
      },
    });
  }

  async maintenanceTimeline(search?: string) {
    const where = this.assetSearchWhere(search);
    return this.prisma.trackedAsset.findMany({
      where,
      orderBy: [{ assetCode: "asc" }],
      take: ASSET_SEARCH_LIMIT,
      include: {
        employee: { select: { id: true, name: true, email: true } },
        typeOption: { select: { id: true, nameAr: true, nameEn: true, codePrefix: true } },
        maintenance: {
          orderBy: { maintenanceDate: "desc" },
          take: 2,
          include: { invoices: { select: fileMetadataSelect } },
        },
        locationHistory: { orderBy: { changedAt: "desc" }, take: 2 },
      },
    });
  }

  async maintenanceReport(search?: string, skip = 0, take = ASSET_SEARCH_LIMIT) {
    const where = this.assetSearchWhere(search);
    const [data, total] = await this.prisma.$transaction([
      this.prisma.trackedAsset.findMany({
        where,
        orderBy: [{ assetCode: "asc" }],
        skip,
        take,
        select: {
          id: true,
          assetCode: true,
          modelName: true,
          location: true,
          branch: true,
          department: true,
          employee: { select: { id: true, name: true, email: true } },
          maintenance: {
            orderBy: [{ maintenanceDate: "desc" }, { id: "desc" }],
            select: {
              id: true,
              assetId: true,
              maintenanceDate: true,
              summary: true,
              details: true,
              createdByName: true,
            },
          },
          locationHistory: {
            orderBy: [{ changedAt: "desc" }, { id: "desc" }],
            select: {
              id: true,
              assetId: true,
              fromLocation: true,
              toLocation: true,
              fromDepartment: true,
              toDepartment: true,
              fromEmployeeName: true,
              fromEmployeeEmail: true,
              toEmployeeName: true,
              toEmployeeEmail: true,
              changedByName: true,
              changedAt: true,
            },
          },
        },
      }),
      this.prisma.trackedAsset.count({ where }),
    ]);

    return { data, total, skip, take };
  }

  async report() {
    const [assets, maintenanceRecords] = await this.prisma.$transaction([
      this.prisma.trackedAsset.findMany({
        orderBy: { assetCode: "asc" },
        select: {
          id: true,
          assetCode: true,
          type: true,
          typeOption: { select: { id: true, nameAr: true, nameEn: true, codePrefix: true } },
          modelName: true,
          location: true,
          branch: true,
        },
      }),
      this.prisma.assetMaintenance.findMany({
        orderBy: { maintenanceDate: "desc" },
        select: {
          assetId: true,
          summary: true,
          maintenanceDate: true,
        },
      }),
    ]);

    const maintenanceByAsset = new Map<string, number>();
    const issues = new Map<string, { summary: string; count: number; assetIds: Set<string> }>();
    const latestMaintenanceByAsset = new Map<string, Date>();

    for (const record of maintenanceRecords) {
      maintenanceByAsset.set(record.assetId, (maintenanceByAsset.get(record.assetId) ?? 0) + 1);
      if (!latestMaintenanceByAsset.has(record.assetId)) {
        latestMaintenanceByAsset.set(record.assetId, record.maintenanceDate);
      }

      const normalizedSummary = record.summary.trim().toLocaleLowerCase().replace(/\s+/g, " ");
      if (!normalizedSummary) continue;
      const issue = issues.get(normalizedSummary) ?? {
        summary: record.summary.trim(),
        count: 0,
        assetIds: new Set<string>(),
      };
      issue.count += 1;
      issue.assetIds.add(record.assetId);
      issues.set(normalizedSummary, issue);
    }

    const assetsWithMaintenance = assets.filter((asset) => maintenanceByAsset.has(asset.id)).length;
    const frequentMaintenanceThreshold = 3;
    const frequentAssets = assets
      .map((asset) => ({
        ...asset,
        maintenanceCount: maintenanceByAsset.get(asset.id) ?? 0,
        lastMaintenanceDate: latestMaintenanceByAsset.get(asset.id)?.toISOString() ?? null,
      }))
      .filter((asset) => asset.maintenanceCount >= frequentMaintenanceThreshold)
      .sort((left, right) => right.maintenanceCount - left.maintenanceCount || left.assetCode.localeCompare(right.assetCode));

    return {
      totalAssets: assets.length,
      assetsWithMaintenance,
      assetsWithoutMaintenance: assets.length - assetsWithMaintenance,
      totalMaintenanceRecords: maintenanceRecords.length,
      frequentMaintenanceThreshold,
      frequentMaintenanceAssets: frequentAssets,
      recurringIssues: Array.from(issues.values())
        .map(({ assetIds, ...issue }) => ({ ...issue, assetCount: assetIds.size }))
        .sort((left, right) => right.count - left.count || left.summary.localeCompare(right.summary))
        .slice(0, 10),
    };
  }

  async photo(assetId: string, photoId: string) {
    const photo = await this.prisma.assetPhoto.findFirst({
      where: { id: photoId, assetId },
      select: { fileName: true, fileData: true, mimeType: true },
    });
    if (!photo) throw new NotFoundException("Asset photo not found");
    return { fileName: photo.fileName, fileUrl: photo.fileData, mimeType: photo.mimeType };
  }

  async invoice(assetId: string, maintenanceId: string, invoiceId: string) {
    const invoice = await this.prisma.assetMaintenanceInvoice.findFirst({
      where: { id: invoiceId, maintenanceId, maintenance: { assetId } },
      select: { fileName: true, fileData: true, mimeType: true },
    });
    if (!invoice) throw new NotFoundException("Maintenance invoice not found");
    return { fileName: invoice.fileName, fileUrl: invoice.fileData, mimeType: invoice.mimeType };
  }

  private assetSearchWhere(search?: string): Prisma.TrackedAssetWhereInput {
    const query = search?.trim();
    if (!query) return {};
    return {
      OR: [
        { assetCode: { contains: query, mode: "insensitive" } },
        { modelName: { contains: query, mode: "insensitive" } },
        { serialNumber: { contains: query, mode: "insensitive" } },
        { manufacturerSerialNumber: { contains: query, mode: "insensitive" } },
        { location: { contains: query, mode: "insensitive" } },
        { branch: { contains: query, mode: "insensitive" } },
        { department: { contains: query, mode: "insensitive" } },
        { employee: { is: { name: { contains: query, mode: "insensitive" } } } },
        { employee: { is: { email: { contains: query, mode: "insensitive" } } } },
      ],
    };
  }

  private readonly detailInclude = {
    employee: { select: { id: true, name: true, email: true } },
    typeOption: { select: { id: true, nameAr: true, nameEn: true, codePrefix: true } },
    locationHistory: { orderBy: { changedAt: "desc" as const } },
    photos: {
      select: {
        ...fileMetadataSelect,
        assetId: true,
        caption: true,
        location: true,
        department: true,
        employeeName: true,
        employeeEmail: true,
        uploadedByName: true,
      },
      orderBy: { createdAt: "desc" as const },
    },
    device: {
      select: {
        id: true,
        computerName: true,
        loggedInUser: true,
        osName: true,
        osVersion: true,
        osBuild: true,
        domain: true,
        ipAddresses: true,
        formFactor: true,
        computerManufacturer: true,
        computerModel: true,
        computerSerialNumber: true,
        lastSeenAt: true,
        cpu: { select: { model: true, cores: true, threads: true, clockSpeedMhz: true } },
        motherboard: { select: { manufacturer: true, model: true } },
        ramModules: { select: { capacityGb: true } },
      },
    },
  } satisfies Prisma.TrackedAssetInclude;

  private async requireBranch(branch: string) {
    const exists = await this.prisma.branch.findUnique({
      where: { name: branch },
      select: { name: true, isActive: true },
    });
    if (!exists || !exists.isActive) throw new BadRequestException("Select an active branch registered in the system");
  }

  private async requireDepartment(
    transaction: Prisma.TransactionClient,
    department: string | null,
  ) {
    if (!department) return;
    const option = await transaction.lookupOption.findUnique({
      where: {
        kind_normalizedName: {
          kind: LookupKind.DEPARTMENT,
          normalizedName: department.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US"),
        },
      },
      select: { isActive: true },
    });
    if (!option?.isActive) {
      throw new BadRequestException("Select an active department from the configured list");
    }
  }

  private assetTypeKey(value: string) {
    return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
  }

  private normalizeMaintenanceItemName(value: string) {
    const name = value.normalize("NFKC").trim().replace(/\s+/g, " ");
    if (name.length < 2 || name.length > 160) {
      throw new BadRequestException("Maintenance item name must be between 2 and 160 characters");
    }
    return name;
  }

  private maintenanceItemKey(value: string) {
    return this.normalizeMaintenanceItemName(value).toLocaleLowerCase("en-US");
  }

  private async resolveEmployee(
    transaction: Prisma.TransactionClient,
    input: { employeeId?: string; employeeName?: string; employeeEmail?: string },
  ) {
    if (input.employeeId) {
      const employee = await transaction.assetEmployee.findUnique({ where: { id: input.employeeId } });
      if (!employee) throw new NotFoundException("Asset employee not found");
      return employee;
    }

    const name = input.employeeName?.trim();
    const email = input.employeeEmail?.trim().toLowerCase();
    if (!name && !email) return null;
    if (!name || !email) {
      throw new BadRequestException("Both employee name and email are required");
    }
    await transaction.cpanelAccount.updateMany({
      where: { username: email },
      data: { displayName: name },
    });
    return transaction.assetEmployee.upsert({
      where: { email },
      create: { name, email },
      update: { name, email },
    });
  }

  private validateInvoice(file: UploadedAssetFile) {
    if (file.size < 1 || file.size > MAX_FILE_SIZE) {
      throw new BadRequestException("Each invoice must be between 1 byte and 10 MB");
    }
    const signature = file.buffer.subarray(0, 8);
    const valid =
      (file.mimetype === "application/pdf" && signature.subarray(0, 5).toString("ascii") === "%PDF-") ||
      (file.mimetype === "image/png" && signature.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
      (file.mimetype === "image/jpeg" && signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff);
    if (!valid) throw new BadRequestException("Only valid PDF, PNG, or JPEG invoices are accepted");
  }

  private validatePhoto(file: UploadedAssetFile) {
    if (file.size < 1 || file.size > MAX_FILE_SIZE) {
      throw new BadRequestException("A photo must be between 1 byte and 10 MB");
    }
    const signature = file.buffer.subarray(0, 8);
    const valid =
      (file.mimetype === "image/png" && signature.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
      (file.mimetype === "image/jpeg" && signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff);
    if (!valid) throw new BadRequestException("Only valid PNG or JPEG photos are accepted");
  }

  private safeFileName(fileName: string) {
    return fileName.replace(/[^\w .()-]/g, "_").slice(0, 180) || "attachment";
  }
}
