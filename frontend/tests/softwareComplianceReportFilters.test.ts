import assert from "node:assert/strict";
import test from "node:test";
import { freshnessLabel, softwareComplianceReportParams } from "../src/lib/softwareComplianceHelpers.ts";

test("report parameters omit empty filters and trim free text", () => {
  assert.deepEqual(softwareComplianceReportParams({}), {});
  assert.deepEqual(
    softwareComplianceReportParams({
      policyId: "policy-1",
      state: "CRITICAL",
      criticality: "HIGH",
      freshness: "STALE",
      branch: "  Riyadh  ",
      department: " IT ",
      device: " PC-001 ",
    }),
    {
      policyId: "policy-1",
      state: "CRITICAL",
      criticality: "HIGH",
      freshness: "STALE",
      branch: "Riyadh",
      department: "IT",
      device: "PC-001",
    },
  );
  assert.deepEqual(
    softwareComplianceReportParams({
      policyId: "",
      state: "",
      criticality: "",
      freshness: "",
      branch: "   ",
      department: "",
      device: "  ",
    }),
    {},
  );
});

test("pagination is only sent when it is a positive integer", () => {
  assert.deepEqual(softwareComplianceReportParams({}, 2, 25), { page: 2, pageSize: 25 });
  assert.deepEqual(softwareComplianceReportParams({}, 0, 0), {});
  assert.deepEqual(softwareComplianceReportParams({}, undefined, undefined), {});
});

test("the export request and the table request build the same filters", () => {
  const filters = { state: "ERROR" as const, branch: " Riyadh ", device: "PC-001" };
  const tableParams = softwareComplianceReportParams(filters, 3, 50);
  const exportParams = softwareComplianceReportParams(filters);
  const { page: _page, pageSize: _pageSize, ...tableFilters } = tableParams;
  assert.deepEqual(tableFilters, exportParams);
});

test("inventory freshness labels are distinct in Arabic and English", () => {
  assert.equal(freshnessLabel("FRESH", false), "حديث");
  assert.equal(freshnessLabel("STALE", false), "قديم");
  assert.equal(freshnessLabel("NEVER", false), "لم يُجمع");
  assert.equal(freshnessLabel("FRESH", true), "Fresh");
  assert.equal(freshnessLabel("STALE", true), "Stale");
  assert.equal(freshnessLabel("NEVER", true), "Never collected");
  assert.equal(freshnessLabel("", true), "Unknown");
});
