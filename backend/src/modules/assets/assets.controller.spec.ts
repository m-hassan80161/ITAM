import "reflect-metadata";
import { ExecutionContext, ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { UserRole } from "@prisma/client";
import { RolesGuard } from "../auth/roles.guard";
import { ROLES_KEY } from "../auth/roles.decorator";
import { AssetsController } from "./assets.controller";
import { AssetAnalyticsController } from "./analytics/asset-analytics.controller";

describe("maintenance cost endpoint access", () => {
  const allowedRoles = [UserRole.ADMIN, UserRole.SUPER_ADMIN];
  const guard = new RolesGuard(new Reflector());

  const contextFor = (controller: Function, handler: Function, role: UserRole) => ({
    getHandler: () => handler,
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
  }) as unknown as ExecutionContext;

  it("keeps the maintenance catalog and history behind the existing asset roles", () => {
    expect(Reflect.getMetadata(ROLES_KEY, AssetsController)).toEqual(allowedRoles);
    for (const role of allowedRoles) {
      expect(guard.canActivate(contextFor(AssetsController, AssetsController.prototype.maintenanceCatalog, role))).toBe(true);
      expect(guard.canActivate(contextFor(AssetsController, AssetsController.prototype.maintenanceCostHistory, role))).toBe(true);
      expect(guard.canActivate(contextFor(AssetsController, AssetsController.prototype.maintenanceLogList, role))).toBe(true);
      expect(guard.canActivate(contextFor(AssetsController, AssetsController.prototype.exportMaintenanceLog, role))).toBe(true);
    }
    for (const role of [UserRole.EMPLOYEE, UserRole.MANAGER]) {
      expect(() => guard.canActivate(contextFor(AssetsController, AssetsController.prototype.maintenanceCatalog, role))).toThrow(ForbiddenException);
      expect(() => guard.canActivate(contextFor(AssetsController, AssetsController.prototype.maintenanceCostHistory, role))).toThrow(ForbiddenException);
      expect(() => guard.canActivate(contextFor(AssetsController, AssetsController.prototype.maintenanceLogList, role))).toThrow(ForbiddenException);
      expect(() => guard.canActivate(contextFor(AssetsController, AssetsController.prototype.exportMaintenanceLog, role))).toThrow(ForbiddenException);
    }
  });

  it("keeps maintenance analytics restricted to existing asset-report roles", () => {
    expect(Reflect.getMetadata(ROLES_KEY, AssetAnalyticsController)).toEqual(allowedRoles);
    for (const role of [UserRole.EMPLOYEE, UserRole.MANAGER]) {
      expect(() => guard.canActivate(contextFor(AssetAnalyticsController, AssetAnalyticsController.prototype.maintenanceItems, role))).toThrow(ForbiddenException);
      expect(() => guard.canActivate(contextFor(AssetAnalyticsController, AssetAnalyticsController.prototype.maintenanceAssets, role))).toThrow(ForbiddenException);
    }
  });
});
