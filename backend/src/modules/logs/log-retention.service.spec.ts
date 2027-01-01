import { PrismaService } from "../../common/prisma/prisma.service";
import { LogRetentionService } from "./log-retention.service";

describe("LogRetentionService", () => {
  it("deletes expired logs in batches using a 90-day cutoff", async () => {
    const findMany = jest.fn()
      .mockResolvedValueOnce([{ id: "old-log-1" }, { id: "old-log-2" }])
      .mockResolvedValueOnce([]);
    const deleteMany = jest.fn().mockResolvedValue({ count: 2 });
    const service = new LogRetentionService({
      applicationLog: { findMany, deleteMany },
    } as unknown as PrismaService);
    const now = Date.now();

    await expect(service.purgeExpiredLogs()).resolves.toBe(2);

    const cutoff = findMany.mock.calls[0][0].where.timestamp.lt as Date;
    expect(cutoff.getTime()).toBeGreaterThanOrEqual(now - 90 * 24 * 60 * 60 * 1000 - 1000);
    expect(cutoff.getTime()).toBeLessThanOrEqual(now - 90 * 24 * 60 * 60 * 1000 + 1000);
    expect(deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["old-log-1", "old-log-2"] } },
    });
  });
});
