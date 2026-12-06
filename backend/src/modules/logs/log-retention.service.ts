import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../../common/prisma/prisma.service";

const LOG_RETENTION_DAYS = 90;
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const DELETE_BATCH_SIZE = 5000;

@Injectable()
export class LogRetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LogRetentionService.name);
  private cleanupInterval?: ReturnType<typeof setInterval>;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    void this.purgeExpiredLogs().catch((error: unknown) => {
      this.logCleanupFailure(error);
    });
    this.cleanupInterval = setInterval(() => {
      void this.purgeExpiredLogs().catch((error: unknown) => {
        this.logCleanupFailure(error);
      });
    }, CLEANUP_INTERVAL_MS);
    this.cleanupInterval.unref?.();
  }

  onModuleDestroy() {
    if (this.cleanupInterval) clearInterval(this.cleanupInterval);
  }

  async purgeExpiredLogs() {
    const expiresBefore = new Date(Date.now() - LOG_RETENTION_DAYS * CLEANUP_INTERVAL_MS);
    let deletedCount = 0;

    while (true) {
      const expiredLogs = await this.prisma.applicationLog.findMany({
        where: { timestamp: { lt: expiresBefore } },
        orderBy: { timestamp: "asc" },
        take: DELETE_BATCH_SIZE,
        select: { id: true },
      });
      if (!expiredLogs.length) break;

      const result = await this.prisma.applicationLog.deleteMany({
        where: { id: { in: expiredLogs.map(({ id }) => id) } },
      });
      deletedCount += result.count;
      if (expiredLogs.length < DELETE_BATCH_SIZE) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    this.logger.log(
      `System log retention sweep completed: deleted ${deletedCount} records older than ${LOG_RETENTION_DAYS} days.`,
    );
    return deletedCount;
  }

  private logCleanupFailure(error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    this.logger.error(`Scheduled system log cleanup failed: ${reason}`);
  }
}
