import type { AppUser, TicketEmployeeOption } from "../../lib/api";

export type EmployeeCreationField =
  | "fullName"
  | "username"
  | "password"
  | "branch"
  | "department";

export type EmployeeCreationError = "required" | "invalidEmail" | "tooShort";

export interface EmployeeCreationDraft {
  fullName: string;
  username: string;
  password: string;
  branch: string;
  department: string;
}

export interface EmployeeSelectionState {
  employee: TicketEmployeeOption | null;
  contactPhone: string;
  contactEmail: string;
  branchOverride: string;
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmployeeEmail(value: string): boolean {
  return emailPattern.test(value.trim());
}

export function validateEmployeeCreationDraft(
  draft: EmployeeCreationDraft,
): Partial<Record<EmployeeCreationField, EmployeeCreationError>> {
  const errors: Partial<Record<EmployeeCreationField, EmployeeCreationError>> = {};
  if (!draft.fullName.trim()) errors.fullName = "required";
  if (!draft.username.trim()) errors.username = "required";
  else if (!isValidEmployeeEmail(draft.username)) errors.username = "invalidEmail";
  if (!draft.password) errors.password = "required";
  else if (draft.password.length < 6) errors.password = "tooShort";
  if (!draft.branch.trim()) errors.branch = "required";
  if (!draft.department.trim()) errors.department = "required";
  return errors;
}

export function allowedBranchesForUser(
  branches: string[],
  user: Pick<AppUser, "role" | "branch" | "managedBranches">,
): string[] {
  const unique = [...new Set(branches.map((branch) => branch.trim()).filter(Boolean))];
  if (user.role === "SUPER_ADMIN") return unique;
  if (user.role === "ADMIN") {
    return user.branch && unique.includes(user.branch) ? [user.branch] : [];
  }
  if (user.role === "MANAGER") {
    const allowed = new Set(
      [...(user.managedBranches ?? []), ...(user.branch ? [user.branch] : [])]
        .map((branch) => branch.trim())
        .filter(Boolean),
    );
    return unique.filter((branch) => allowed.has(branch));
  }
  return [];
}

export function shouldShowCreateEmployeeAction(params: {
  canCreateEmployee: boolean;
  loading: boolean;
  loadError: string;
  matchCount: number;
}): boolean {
  return (
    params.canCreateEmployee &&
    !params.loading &&
    !params.loadError &&
    params.matchCount === 0
  );
}

export function employeeContactEmail(employee: TicketEmployeeOption | null): string {
  if (!employee) return "";
  if (employee.verifiedEmail) return employee.verifiedEmail;
  return isValidEmployeeEmail(employee.username) ? employee.username : "";
}

export function applyCreatedEmployeeSelection<
  T extends EmployeeSelectionState,
>(previous: T, employee: TicketEmployeeOption): T {
  return {
    ...previous,
    employee,
    contactPhone: employee.phone ?? "",
    contactEmail: employeeContactEmail(employee),
    branchOverride: employee.branch ?? "",
  };
}
