import assert from "node:assert/strict";
import test from "node:test";
import {
  comparisonModeLabel,
  complianceReasonLabel,
  complianceStateBadgeClass,
  complianceStateLabel,
  criticalityLabel,
  describePolicyChange,
  formatCompliancePercent,
  policyToFormValues,
  scopeModeLabel,
  summarizeComplianceCounts,
} from "../src/lib/softwareComplianceHelpers.ts";

test("status labels are distinct in Arabic and English", () => {
  assert.equal(complianceStateLabel("CRITICAL", false), "حرج");
  assert.equal(complianceStateLabel("ERROR", false), "يتطلب تحديثًا");
  assert.equal(complianceStateLabel("COMPLIANT", false), "متوافق");
  assert.equal(complianceStateLabel("UNKNOWN", false), "غير معروف");
  assert.equal(complianceStateLabel("EXEMPT", false), "مستثنى");

  assert.equal(complianceStateLabel("CRITICAL", true), "Critical");
  assert.equal(complianceStateLabel("ERROR", true), "Update required");
  assert.equal(complianceStateLabel("COMPLIANT", true), "Compliant");
});

test("status colours follow the required semantics", () => {
  assert.match(complianceStateBadgeClass("CRITICAL"), /red/);
  assert.match(complianceStateBadgeClass("ERROR"), /orange/);
  assert.match(complianceStateBadgeClass("COMPLIANT"), /green/);
  assert.match(complianceStateBadgeClass("UNKNOWN"), /slate/);
  assert.match(complianceStateBadgeClass("EXEMPT"), /slate/);
});

test("reasons explain missing software versus outdated software", () => {
  assert.match(complianceReasonLabel("MISSING", false), /غير مثبت/);
  assert.match(complianceReasonLabel("OUTDATED", false), /أقدم/);
  assert.match(complianceReasonLabel("MISSING", true), /not installed/i);
  assert.match(complianceReasonLabel("OUTDATED", true), /older/i);
  assert.equal(complianceReasonLabel("UNMAPPED_REASON", true), "UNMAPPED_REASON");
});

test("dashboard counts exclude unknown and exempt results from the percentage", () => {
  const summary = summarizeComplianceCounts({
    total: 10,
    compliant: 6,
    critical: 2,
    outdated: 2,
    unknown: 5,
    exempt: 3,
  });
  assert.equal(summary.evaluated, 10);
  assert.equal(summary.compliancePercent, 60);
  assert.equal(summarizeComplianceCounts({ total: 0, compliant: 0, critical: 0, outdated: 0, unknown: 4, exempt: 1 }).compliancePercent, null);
});

test("percent formatting never reports 100% when nothing is evaluable", () => {
  assert.equal(formatCompliancePercent(null, true), "Not evaluable");
  assert.equal(formatCompliancePercent(null, false), "غير قابل للاحتساب");
  assert.equal(formatCompliancePercent(0, true), "0%");
  assert.equal(formatCompliancePercent(87.5, true), "87.5%");
});

test("policy labels cover criticality, comparison and scope", () => {
  assert.equal(criticalityLabel("CRITICAL", true), "Critical");
  assert.equal(criticalityLabel("LOW", false), "منخفضة");
  assert.equal(comparisonModeLabel("EXACT_VERSION", true), "Exact version");
  assert.equal(comparisonModeLabel("MINIMUM_VERSION", false), "الحد الأدنى للإصدار");
  assert.equal(scopeModeLabel("ALL_DEVICES", false), "جميع الأجهزة");
  assert.equal(scopeModeLabel("SELECTED", true), "Selected devices / branches");
});

test("policy form values keep booleans and clear empty text", () => {
  const values = policyToFormValues({
    id: "policy-1",
    name: "7-Zip",
    publisher: null,
    category: "Utility",
    approvedVersion: "24.09",
    minimumVersion: null,
    comparisonMode: "MINIMUM_VERSION",
    criticality: "HIGH",
    isMandatory: true,
    isActive: true,
    scopeMode: "ALL_DEVICES",
    description: null,
    aliasCount: 0,
    targetCount: 0,
    exemptionCount: 0,
    updatedAt: "2027-01-01T00:00:00.000Z",
    createdAt: "2027-01-01T00:00:00.000Z",
  });
  assert.equal(values.publisher, "");
  assert.equal(values.minimumVersion, "");
  assert.equal(values.isMandatory, true);
  assert.equal(values.approvedVersion, "24.09");
});

test("history descriptions render previous and new values", () => {
  assert.equal(describePolicyChange("approvedVersion", "130.0", "131.0", true), "approvedVersion: 130.0 → 131.0");
  assert.equal(describePolicyChange("isActive", true, false, false), "isActive: نعم → لا");
  assert.equal(describePolicyChange("targets", [], ["BRANCH:head office"], true), "targets: — → BRANCH:head office");
  assert.equal(describePolicyChange("category", null, "Browser", true), "category: — → Browser");
});
