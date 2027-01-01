import "reflect-metadata";
import { ExecutionContext, ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { UserRole } from "@prisma/client";
import { PermissionsGuard } from "../permissions/permissions.guard";
import { PERMISSIONS_KEY } from "../permissions/permissions.decorator";
import { AssetsController } from "./assets.controller";
import { AssetAnalyticsController } from "./analytics/asset-analytics.controller";

describe("maintenance cost endpoint access", () => {
  const guard = new PermissionsGuard(new Reflector());
  const allowed = { role: UserRole.ADMIN, permissions: ["maintenance.view", "maintenance.costs.view", "maintenance.export", "reports.view", "reports.assets.view"] };
  const denied = { role: UserRole.EMPLOYEE, permissions: [] };

  const contextFor = (controller: Function, handler: Function, user: { role: UserRole; permissions: string[] }) => ({
    getHandler: () => handler,
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  }) as unknown as ExecutionContext;

  it("keeps the maintenance catalog and history behind maintenance permissions", () => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, AssetsController.prototype.maintenanceCatalog)).toEqual(["maintenance.view"]);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, AssetsController.prototype.maintenanceCostHistory)).toEqual(["maintenance.costs.view"]);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, AssetsController.prototype.exportMaintenanceLog)).toEqual(["maintenance.export"]);
    for (const handler of [
      AssetsController.prototype.maintenanceCatalog,
      AssetsController.prototype.maintenanceCostHistory,
      AssetsController.prototype.maintenanceLogList,
      AssetsController.prototype.exportMaintenanceLog,
    ]) {
      expect(guard.canActivate(contextFor(AssetsController, handler, allowed))).toBe(true);
      expect(() => guard.canActivate(contextFor(AssetsController, handler, denied))).toThrow(ForbiddenException);
    }
  });

  it("keeps maintenance analytics restricted to maintenance-cost permissions", () => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, AssetAnalyticsController.prototype.maintenanceItems)).toEqual(["reports.view", "reports.assets.view", "maintenance.costs.view"]);
    for (const handler of [
      AssetAnalyticsController.prototype.maintenanceItems,
      AssetAnalyticsController.prototype.maintenanceAssets,
    ]) {
      expect(guard.canActivate(contextFor(AssetAnalyticsController, handler, allowed))).toBe(true);
      expect(() => guard.canActivate(contextFor(AssetAnalyticsController, handler, denied))).toThrow(ForbiddenException);
    }
  });
});
