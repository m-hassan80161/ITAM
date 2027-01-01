import assert from "node:assert/strict";
import test from "node:test";
import {
  allowedBranchesForUser,
  applyCreatedEmployeeSelection,
  shouldShowCreateEmployeeAction,
  validateEmployeeCreationDraft,
} from "../src/components/tickets/employeeCreationHelpers.ts";

test("create action appears only when no employees match and the user can create", () => {
  assert.equal(
    shouldShowCreateEmployeeAction({
      canCreateEmployee: true,
      loading: false,
      loadError: "",
      matchCount: 0,
    }),
    true,
  );
  assert.equal(
    shouldShowCreateEmployeeAction({
      canCreateEmployee: false,
      loading: false,
      loadError: "",
      matchCount: 0,
    }),
    false,
  );
  assert.equal(
    shouldShowCreateEmployeeAction({
      canCreateEmployee: true,
      loading: false,
      loadError: "",
      matchCount: 2,
    }),
    false,
  );
  assert.equal(
    shouldShowCreateEmployeeAction({
      canCreateEmployee: true,
      loading: true,
      loadError: "",
      matchCount: 0,
    }),
    false,
  );
  assert.equal(
    shouldShowCreateEmployeeAction({
      canCreateEmployee: true,
      loading: false,
      loadError: "error",
      matchCount: 0,
    }),
    false,
  );
});

test("required field, email, and password validation works", () => {
  const empty = validateEmployeeCreationDraft({
    fullName: "",
    username: "",
    password: "",
    branch: "",
    department: "",
  });
  assert.deepEqual(empty, {
    fullName: "required",
    username: "required",
    password: "required",
    branch: "required",
    department: "required",
  });

  const invalid = validateEmployeeCreationDraft({
    fullName: "Employee One",
    username: "not-an-email",
    password: "12345",
    branch: "Main",
    department: "IT",
  });
  assert.deepEqual(invalid, {
    username: "invalidEmail",
    password: "tooShort",
  });

  const valid = validateEmployeeCreationDraft({
    fullName: "Employee One",
    username: "employee.one@example.com",
    password: "123456",
    branch: "Main",
    department: "IT",
  });
  assert.deepEqual(valid, {});
});

test("branch options respect role scope", () => {
  const branches = ["Main", "North", "West"];
  assert.deepEqual(
    allowedBranchesForUser(branches, {
      role: "SUPER_ADMIN",
      branch: null,
      managedBranches: [],
    }),
    branches,
  );
  assert.deepEqual(
    allowedBranchesForUser(branches, {
      role: "ADMIN",
      branch: "Main",
      managedBranches: [],
    }),
    ["Main"],
  );
  assert.deepEqual(
    allowedBranchesForUser(branches, {
      role: "MANAGER",
      branch: "Main",
      managedBranches: ["North"],
    }),
    ["Main", "North"],
  );
  assert.deepEqual(
    allowedBranchesForUser(branches, {
      role: "EMPLOYEE",
      branch: "Main",
      managedBranches: [],
    }),
    [],
  );
});

test("selecting a created employee updates employee fields and preserves unrelated ticket form state", () => {
  const created = {
    id: "emp-new",
    username: "new.employee@example.com",
    fullName: "New Employee",
    verifiedEmail: null,
    phone: "+201000000000",
    department: "IT",
    branch: "Main",
    role: "EMPLOYEE" as const,
  };
  const previous = {
    employee: null,
    contactPhone: "old-phone",
    contactEmail: "old@example.com",
    branchOverride: "OldBranch",
    title: "Printer is not working",
    category: "PRINTER",
    priority: "HIGH",
    description: "Paper jam on floor 2",
    printerName: "HP LaserJet",
    printerModel: "M404",
    remoteMethods: ["VNC", "ANYDESK"],
    vncId: "vnc-123",
    anydeskId: "any-456",
    visitLocation: "Building A",
    reporterSame: false,
    reporterId: "reporter-1",
    reportedVia: "Phone",
    attachments: ["file.pdf"],
  };

  const updated = applyCreatedEmployeeSelection(previous, created);

  assert.equal(updated.employee?.id, "emp-new");
  assert.equal(updated.contactPhone, "+201000000000");
  assert.equal(updated.contactEmail, "new.employee@example.com");
  assert.equal(updated.branchOverride, "Main");
  assert.equal(updated.title, "Printer is not working");
  assert.equal(updated.category, "PRINTER");
  assert.equal(updated.priority, "HIGH");
  assert.equal(updated.description, "Paper jam on floor 2");
  assert.equal(updated.printerName, "HP LaserJet");
  assert.equal(updated.printerModel, "M404");
  assert.deepEqual(updated.remoteMethods, ["VNC", "ANYDESK"]);
  assert.equal(updated.vncId, "vnc-123");
  assert.equal(updated.anydeskId, "any-456");
  assert.equal(updated.visitLocation, "Building A");
  assert.equal(updated.reporterSame, false);
  assert.equal(updated.reporterId, "reporter-1");
  assert.equal(updated.reportedVia, "Phone");
  assert.deepEqual(updated.attachments, ["file.pdf"]);
});
