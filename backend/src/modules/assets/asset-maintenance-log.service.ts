import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Readable } from "node:stream";
import { PrismaService } from "../../common/prisma/prisma.service";
import { csvCell, buildAssetWhere, createdAtRange } from "./analytics/asset-analytics.utils";
import { AssetMaintenanceLogQueryDto } from "./dto/asset-maintenance-log-query.dto";

const EXPORT_BATCH_SIZE = 500;

const maintenanceLogSelect = {
  id: true,
  assetId: true,
  maintenanceDate: true,
  summary: true,
  details: true,
  laborCost: true,
  totalCost: true,
  costRecorded: true,
  createdByName: true,
  items: {
    orderBy: { id: "asc" as const },
    select: {
      id: true,
      catalogItemId: true,
      itemName: true,
      quantity: true,
      unitPrice: true,
      totalPrice: true,
    },
  },
  asset: {
    select: {
      id: true,
      assetCode: true,
      serialNumber: true,
      manufacturerSerialNumber: true,
      modelName: true,
      branch: true,
      typeOption: { select: { nameAr: true, nameEn: true } },
    },
  },
} satisfies Prisma.AssetMaintenanceSelect;

type MaintenanceLogRecord = Prisma.AssetMaintenanceGetPayload<{
  select: typeof maintenanceLogSelect;
}>;

@Injectable()
export class AssetMaintenanceLogService {
  constructor(private readonly prisma: PrismaService) {}

  private where(query: AssetMaintenanceLogQueryDto): Prisma.AssetMaintenanceWhereInput {
    const { from: _from, to: _to, ...assetFilters } = query;
    const range = createdAtRange(query);
    const conditions: Prisma.AssetMaintenanceWhereInput[] = [
      { asset: { is: buildAssetWhere(assetFilters) } },
    ];

    if (range) conditions.push({ maintenanceDate: range });
    if (query.assetId) conditions.push({ assetId: query.assetId });

    const itemName = query.itemName?.trim();
    if (itemName) {
      conditions.push({
        items: { some: { itemName: { contains: itemName, mode: "insensitive" } } },
      });
    }

    const search = query.search?.trim();
    if (search) {
      conditions.push({
        OR: [
          { asset: { is: { assetCode: { contains: search, mode: "insensitive" } } } },
          { asset: { is: { modelName: { contains: search, mode: "insensitive" } } } },
          { asset: { is: { serialNumber: { contains: search, mode: "insensitive" } } } },
          { asset: { is: { manufacturerSerialNumber: { contains: search, mode: "insensitive" } } } },
        ],
      });
    }

    return { AND: conditions };
  }

  async list(query: AssetMaintenanceLogQueryDto) {
    const where = this.where(query);
    const page = Math.max(1, query.page || 1);
    const pageSize = Math.min(100, Math.max(10, query.pageSize || 25));
    const [total, records] = await this.prisma.$transaction([
      this.prisma.assetMaintenance.count({ where }),
      this.prisma.assetMaintenance.findMany({
        where,
        orderBy: [{ maintenanceDate: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: maintenanceLogSelect,
      }),
    ]);

    return {
      records,
      pagination: {
        page,
        pageSize,
        total,
        pageCount: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  exportCsv(query: AssetMaintenanceLogQueryDto): Readable {
    const where = this.where(query);
    return Readable.from(this.csvRows(where));
  }

  private async *csvRows(where: Prisma.AssetMaintenanceWhereInput) {
    yield "\uFEFF";
    yield [
      "الجهاز",
      "الرقم التسلسلي",
      "الفرع",
      "تاريخ الصيانة",
      "بنود الصيانة وتكلفة كل بند",
      "تكلفة العمالة",
      "إجمالي تكلفة الصيانة",
      "الفني أو المستخدم المسؤول",
      "ملاحظات الصيانة",
    ].map(csvCell).join(",") + "\r\n";

    let last: Pick<MaintenanceLogRecord, "id" | "maintenanceDate"> | undefined;
    while (true) {
      const afterLast = last
        ? {
            AND: [
              where,
              {
                OR: [
                  { maintenanceDate: { lt: last.maintenanceDate } },
                  { maintenanceDate: last.maintenanceDate, id: { lt: last.id } },
                ],
              },
            ],
          }
        : where;
      const records = await this.prisma.assetMaintenance.findMany({
        where: afterLast,
        orderBy: [{ maintenanceDate: "desc" }, { id: "desc" }],
        take: EXPORT_BATCH_SIZE,
        select: maintenanceLogSelect,
      });
      if (!records.length) return;

      for (const record of records) {
        yield this.csvRecord(record);
      }

      last = records[records.length - 1];
      if (records.length < EXPORT_BATCH_SIZE) return;
    }
  }

  private csvRecord(record: MaintenanceLogRecord): string {
    const itemDetails = record.items
      .map((item) => `${item.itemName} — ${item.quantity.toString()} × ${item.unitPrice.toFixed(2)} = ${item.totalPrice.toFixed(2)}`)
      .join("؛ ");
    const serialNumber = record.asset.serialNumber ?? record.asset.manufacturerSerialNumber ?? "";
    return [
      record.asset.assetCode,
      serialNumber,
      record.asset.branch ?? "",
      record.maintenanceDate,
      itemDetails,
      record.costRecorded ? record.laborCost.toFixed(2) : "",
      record.costRecorded ? record.totalCost.toFixed(2) : "",
      record.createdByName,
      record.details ?? record.summary,
    ].map(csvCell).join(",") + "\r\n";
  }
}
