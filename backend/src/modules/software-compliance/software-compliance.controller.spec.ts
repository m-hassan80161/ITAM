import { ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PERMISSIONS_KEY } from "../permissions/permissions.decorator";
import { PermissionsGuard } from "../permissions/permissions.guard";
import { SoftwareComplianceController } from "./software-compliance.controller";

const employee = { role: "EMPLOYEE", permissions: ["tickets.view", "inventory.view_own"] };
const admin = {
  role: "ADMIN",
  permissions: [
    "inventory.view",
    "software.compliance.view",
    "software.compliance.export",
    "software.policies.create",
    "software.policies.update",
    "software.policies.disable",
  ],
};

function contextFor(handler: unknown, user: unknown) {
  return {
    getHandler: () => handler,
    getClass: () => SoftwareComplianceController,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as never;
}

describe("SoftwareComplianceController authorization", () => {
  const guard = new PermissionsGuard(new Reflector());

  it("protects every endpoint with catalog permissions", () => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, SoftwareComplianceController.prototype.overview))
      .toEqual(["software.compliance.view"]);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, SoftwareComplianceController.prototype.createPolicy))
      .toEqual(["software.policies.create"]);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, SoftwareComplianceController.prototype.updatePolicy))
      .toEqual(["software.policies.update"]);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, SoftwareComplianceController.prototype.setPolicyStatus))
      .toEqual(["software.policies.disable"]);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, SoftwareComplianceController.prototype.exportReport))
      .toEqual(["software.compliance.view", "software.compliance.export"]);
  });

  it("rejects employees from every management and reporting endpoint", () => {
    for (const handler of [
      SoftwareComplianceController.prototype.overview,
      SoftwareComplianceController.prototype.policyDetail,
      SoftwareComplianceController.prototype.deviceCompliance,
      SoftwareComplianceController.prototype.report,
      SoftwareComplianceController.prototype.createPolicy,
      SoftwareComplianceController.prototype.updatePolicy,
      SoftwareComplianceController.prototype.setPolicyStatus,
      SoftwareComplianceController.prototype.addExemption,
      SoftwareComplianceController.prototype.removeExemption,
      SoftwareComplianceController.prototype.exportReport,
    ]) {
      expect(() => guard.canActivate(contextFor(handler, employee))).toThrow(ForbiddenException);
    }
  });

  it("allows an authorized administrator", () => {
    for (const handler of [
      SoftwareComplianceController.prototype.overview,
      SoftwareComplianceController.prototype.createPolicy,
      SoftwareComplianceController.prototype.updatePolicy,
      SoftwareComplianceController.prototype.setPolicyStatus,
      SoftwareComplianceController.prototype.exportReport,
    ]) {
      expect(guard.canActivate(contextFor(handler, admin))).toBe(true);
    }
  });

  it("rejects unauthenticated requests", () => {
    expect(() =>
      guard.canActivate(contextFor(SoftwareComplianceController.prototype.overview, undefined)),
    ).toThrow(ForbiddenException);
  });
});
