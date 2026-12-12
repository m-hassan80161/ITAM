import "reflect-metadata";
import { Readable } from "node:stream";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AssetMaintenanceLogQueryDto } from "./dto/asset-maintenance-log-query.dto";
import { AssetMaintenanceLogService } from "./asset-maintenance-log.service";

async function streamText(stream: Readable): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

describe("AssetMaintenanceLogService", () => {
  it("applies maintenance date, asset, branch, item and serial/model search filters with server pagination", async () => {
    const count = jest.fn().mockResolvedValue(41);
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = {
      assetMaintenance: { count, findMany },
      $transaction: jest.fn((operations: Promise<unknown>[]) => Promise.all(operations)),
    };
    const service = new AssetMaintenanceLogService(prisma as unknown as PrismaService);

    const result = await service.list({
      from: "2026-01-01",
      to: "2026-01-31",
      branch: "North",
      assetId: "asset-1",
      itemName: "Toner",
      search: "SERIAL-1",
      page: 2,
      pageSize: 10,
    });

    expect(result.pagination).toEqual({ page: 2, pageSize: 10, total: 41, pageCount: 5 });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      orderBy: [{ maintenanceDate: "desc" }, { id: "desc" }],
      skip: 10,
      take: 10,
    }));
    const where = count.mock.calls[0][0].where as Prisma.AssetMaintenanceWhereInput;
    expect(where).toMatchObject({
      AND: expect.arrayContaining([
        { assetId: "asset-1" },
        { maintenanceDate: { gte: new Date("2026-01-01T00:00:00.000Z"), lte: new Date("2026-01-31T23:59:59.999Z") } },
        { items: { some: { itemName: { contains: "Toner", mode: "insensitive" } } } },
        { OR: expect.arrayContaining([
          { asset: { is: { serialNumber: { contains: "SERIAL-1", mode: "insensitive" } } } },
        ]) },
      ]),
    });
    expect(where.AND).toContainEqual({ asset: { is: { AND: [{ branch: "North" }] } } });
  });

  it("streams a BOM-prefixed CSV containing historical item price snapshots and safe cells", async () => {
    const record = {
      id: "maintenance-1",
      assetId: "asset-1",
      maintenanceDate: new Date("2026-06-10T12:30:00.000Z"),
      summary: "Replace toner",
      details: "=1+1",
      laborCost: new Prisma.Decimal("15.00"),
      totalCost: new Prisma.Decimal("65.00"),
      costRecorded: true,
      createdByName: "Technician",
      items: [{
        id: "line-1",
        catalogItemId: null,
        itemName: "Toner",
        quantity: new Prisma.Decimal("2"),
        unitPrice: new Prisma.Decimal("25.00"),
        totalPrice: new Prisma.Decimal("50.00"),
      }],
      asset: {
        id: "asset-1",
        assetCode: "=HYPERLINK",
        serialNumber: "SN-1",
        manufacturerSerialNumber: null,
        modelName: "Printer",
        branch: "North",
        typeOption: { nameAr: "طابعة", nameEn: "Printer" },
      },
    };
    const batch = Array.from({ length: 500 }, (_, index) => ({
      ...record,
      id: `maintenance-${index}`,
      maintenanceDate: new Date(record.maintenanceDate.getTime() - index * 1000),
    }));
    const findMany = jest.fn()
      .mockResolvedValueOnce(batch)
      .mockResolvedValueOnce([]);
    const service = new AssetMaintenanceLogService({
      assetMaintenance: { findMany },
    } as unknown as PrismaService);

    const output = await streamText(service.exportCsv(new AssetMaintenanceLogQueryDto()));

    expect(output.startsWith("\uFEFF")).toBe(true);
    expect(output).toContain("'=HYPERLINK");
    expect(output).toContain("Toner — 2 × 25.00 = 50.00");
    expect(output).toContain('"15.00","65.00"');
    expect(output).toContain("'=1+1");
    expect(findMany).toHaveBeenCalledTimes(2);
    expect(findMany.mock.calls[1][0].where.AND[1]).toMatchObject({
      OR: [{ maintenanceDate: { lt: batch[batch.length - 1].maintenanceDate } }, expect.any(Object)],
    });
  });
});
