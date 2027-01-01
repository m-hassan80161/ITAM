import { HealthController } from "./health.controller";
import { PrismaService } from "../prisma/prisma.service";

describe("HealthController", () => {
  it("returns liveness without touching the database", async () => {
    const prisma = {
      $queryRaw: jest.fn(async () => [{ "?column?": 1 }]),
    };
    const controller = new HealthController(prisma as unknown as PrismaService);

    expect(controller.live()).toEqual({ status: "ok" });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it("checks database readiness", async () => {
    const prisma = {
      $queryRaw: jest.fn(async () => [{ "?column?": 1 }]),
    };
    const controller = new HealthController(prisma as unknown as PrismaService);

    await expect(controller.ready()).resolves.toEqual({ status: "ok" });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });
});
