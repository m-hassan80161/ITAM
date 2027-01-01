import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { TicketCategory, TicketPriority, UserRole } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { LogsService } from "../logs/logs.service";
import { SlaService } from "./sla/sla.service";
import { TicketResolutionMetricsService } from "./analytics/ticket-resolution-metrics.service";
import { TicketAccessService } from "./ticket-access.service";
import { NotificationsService } from "../notifications/notifications.service";
import { CreateTicketDto } from "./dto/create-ticket.dto";
import { TicketsService } from "./tickets.service";

const employeeRecord = {
  id: "emp-1",
  username: "emp1@example.com",
  fullName: "Employee One",
  verifiedEmail: "emp1@example.com",
  phone: "+201000000000",
  department: "IT",
  branch: "Main",
  role: UserRole.EMPLOYEE,
};

const basePermissions = [
  "dashboard.view", "tickets.view", "tickets.view_assigned", "tickets.create",
  "tickets.edit", "tickets.assign", "tickets.approve", "tickets.comment",
  "tickets.progress", "tickets.export",
];

function account(overrides: Partial<AuthenticatedUser>): AuthenticatedUser {
  return {
    id: "admin-1",
    username: "admin",
    fullName: "Admin User",
    phone: null,
    department: null,
    role: UserRole.ADMIN,
    branch: "Main",
    managedBranches: [],
    permissions: [...basePermissions],
    ...overrides,
  };
}

const admin = account({});
const manager = account({
  id: "manager-1",
  username: "manager",
  fullName: "Manager User",
  role: UserRole.MANAGER,
  branch: null,
  managedBranches: ["Main"],
});
const employee = account({
  id: "employee-actor",
  username: "employee.actor@example.com",
  fullName: "Employee Actor",
  role: UserRole.EMPLOYEE,
  branch: "Main",
  permissions: ["tickets.view", "tickets.create", "tickets.comment"],
});

function createService() {
  const accounts: Record<string, unknown> = {
    "emp-1": employeeRecord,
    "admin-1": { id: "admin-1", role: UserRole.ADMIN, isActive: true },
    "manager-1": { id: "manager-1", role: UserRole.MANAGER, isActive: true },
    "reporter-1": { id: "reporter-1", role: UserRole.EMPLOYEE, isActive: true },
  };
  const createTicket = jest.fn().mockImplementation((args: { data: Record<string, unknown> }) =>
    Promise.resolve({
      id: "ticket-1",
      ticketNumber: 101,
      ...args.data,
    }),
  );
  const findFirst = jest.fn().mockImplementation(({ where }: { where: Record<string, unknown> }) => {
    if (where.role === UserRole.EMPLOYEE) {
      return Promise.resolve(where.id === employeeRecord.id ? employeeRecord : null);
    }
    if (where.role === UserRole.MANAGER) {
      return Promise.resolve({ id: "manager-1" });
    }
    if (typeof where.id === "string") {
      return Promise.resolve(accounts[where.id] ?? null);
    }
    return Promise.resolve(null);
  });
  const findMany = jest.fn().mockResolvedValue([employeeRecord]);
  const count = jest.fn().mockResolvedValue(1);
  const branchFindUnique = jest.fn().mockImplementation(({ where }: { where: { name: string } }) =>
    Promise.resolve({ name: where.name, isActive: true }),
  );
  const lookupFindUnique = jest.fn().mockResolvedValue({ isActive: true });
  const prisma = {
    ticket: { create: createTicket },
    branch: { findUnique: branchFindUnique },
    lookupOption: { findUnique: lookupFindUnique },
    adminAccount: { findFirst, findMany, count },
    $transaction: jest.fn((operations: unknown) => {
      if (Array.isArray(operations)) return Promise.all(operations as Promise<unknown>[]);
      return Promise.resolve([]);
    }),
  };
  const prismaService = prisma as unknown as PrismaService;
  const service = new TicketsService(
    prismaService,
    {
      audit: jest.fn().mockReturnValue({}),
      safeRecord: jest.fn().mockResolvedValue(undefined),
    } as unknown as LogsService,
    { dueDates: jest.fn().mockResolvedValue({ responseDueAt: null, resolutionDueAt: null }) } as unknown as SlaService,
    { summarize: jest.fn().mockResolvedValue({ net: { averageMinutes: null } }) } as unknown as TicketResolutionMetricsService,
    new TicketAccessService(prismaService),
    { create: jest.fn(), createMany: jest.fn().mockResolvedValue(undefined) } as unknown as NotificationsService,
  );
  return { service, createTicket, findMany, count, findFirst };
}

function ticketInput(overrides: Partial<CreateTicketDto> = {}): CreateTicketDto {
  return {
    title: "Printer issue",
    description: "Printer is jammed and not responding",
    category: TicketCategory.HARDWARE,
    priority: TicketPriority.HIGH,
    ...overrides,
  };
}

describe("TicketsService createTicket intake", () => {
  it("creates a ticket for an existing employee and derives identity from the employee record", async () => {
    const { service, createTicket } = createService();
    await service.createTicket(admin, ticketInput({
      affectedEmployeeId: "emp-1",
      reportedBy: "emp-1",
      reportedVia: "Phone",
    }));
    const data = createTicket.mock.calls[0][0].data;
    expect(data.affectedEmployeeId).toBe("emp-1");
    expect(data.requesterId).toBeNull();
    expect(data.requesterName).toBe("Employee One");
    expect(data.requesterUsername).toBe("emp1@example.com");
    expect(data.requesterEmail).toBe("emp1@example.com");
    expect(data.requesterPhone).toBe("+201000000000");
    expect(data.departmentId).toBe("IT");
    expect(data.branch).toBe("Main");
    expect(data.originBranch).toBe("Main");
    expect(data.requesterLocation).toBe("Main");
    expect(data.reportedBy).toBe("emp-1");
    expect(data.reportedVia).toBe("Phone");
    expect(data.createdAt).toBeUndefined();
    expect(data.statusHistory.create.changedById).toBe("admin-1");
    expect(data.assignedAdminId).toBe("admin-1");
  });

  it("allows a manager to create a ticket for an employee in a managed branch", async () => {
    const { service, createTicket } = createService();
    await service.createTicket(manager, ticketInput({
      affectedEmployeeId: "emp-1",
      reportedBy: "emp-1",
      reportedVia: "Phone",
    }));
    const data = createTicket.mock.calls[0][0].data;
    expect(data.branch).toBe("Main");
    expect(data.requesterName).toBe("Employee One");
    expect(data.departmentId).toBe("IT");
  });

  it("defaults the reporter to the affected employee when reportedBy is omitted", async () => {
    const { service, createTicket } = createService();
    await service.createTicket(admin, ticketInput({ affectedEmployeeId: "emp-1" }));
    const data = createTicket.mock.calls[0][0].data;
    expect(data.reportedBy).toBe("emp-1");
    expect(data.reportedVia).toBe("Phone");
  });

  it("allows clearing the saved employee email and phone with explicit empty values", async () => {
    const { service, createTicket } = createService();
    await service.createTicket(admin, ticketInput({
      affectedEmployeeId: "emp-1",
      requesterEmail: "",
      requesterPhone: "",
    }));
    const data = createTicket.mock.calls[0][0].data;
    expect(data.requesterEmail).toBeUndefined();
    expect(data.requesterPhone).toBeUndefined();
  });

  it("allows a corrected contact email and phone to override the employee record", async () => {
    const { service, createTicket } = createService();
    await service.createTicket(admin, ticketInput({
      affectedEmployeeId: "emp-1",
      requesterEmail: "Corrected@Example.com",
      requesterPhone: "+201111111111",
    }));
    const data = createTicket.mock.calls[0][0].data;
    expect(data.requesterEmail).toBe("corrected@example.com");
    expect(data.requesterPhone).toBe("+201111111111");
  });

  it("rejects an invalid affected employee reference", async () => {
    const { service } = createService();
    await expect(service.createTicket(admin, ticketInput({
      affectedEmployeeId: "missing-employee",
    }))).rejects.toBeInstanceOf(BadRequestException);
  });

  it("forbids non-support employees from creating a ticket for another employee", async () => {
    const { service } = createService();
    await expect(service.createTicket(employee, ticketInput({
      affectedEmployeeId: "emp-1",
    }))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("rejects an employee outside a manager's managed branches", async () => {
    const { service } = createService();
    const otherManager = { ...manager, managedBranches: ["Other branch"] };
    await expect(service.createTicket(otherManager, ticketInput({
      affectedEmployeeId: "emp-1",
    }))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("rejects an invalid reporter reference", async () => {
    const { service } = createService();
    await expect(service.createTicket(admin, ticketInput({
      affectedEmployeeId: "emp-1",
      reportedBy: "missing-reporter",
    }))).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe("TicketsService createTicket remote support combinations", () => {
  it("supports VNC only", async () => {
    const { service, createTicket } = createService();
    await service.createTicket(admin, ticketInput({
      affectedEmployeeId: "emp-1",
      remoteSupportMethods: ["VNC"],
      vncId: "123456",
    }));
    const data = createTicket.mock.calls[0][0].data;
    expect(data.remoteSupportMethods).toEqual(["VNC"]);
    expect(data.remoteSupportType).toBe("VNC");
    expect(data.remoteSupportId).toBe("123456");
    expect(data.vncId).toBe("123456");
    expect(data.anydeskId).toBeUndefined();
  });

  it("supports AnyDesk only", async () => {
    const { service, createTicket } = createService();
    await service.createTicket(admin, ticketInput({
      affectedEmployeeId: "emp-1",
      remoteSupportMethods: ["ANYDESK"],
      anydeskId: "987654",
    }));
    const data = createTicket.mock.calls[0][0].data;
    expect(data.remoteSupportMethods).toEqual(["ANYDESK"]);
    expect(data.remoteSupportType).toBe("ANYDESK");
    expect(data.anydeskId).toBe("987654");
    expect(data.vncId).toBeUndefined();
  });

  it("supports VNC and AnyDesk together", async () => {
    const { service, createTicket } = createService();
    await service.createTicket(admin, ticketInput({
      affectedEmployeeId: "emp-1",
      remoteSupportMethods: ["VNC", "ANYDESK"],
      vncId: "111",
      anydeskId: "222",
    }));
    const data = createTicket.mock.calls[0][0].data;
    expect(data.remoteSupportMethods).toEqual(["VNC", "ANYDESK"]);
    expect(data.vncId).toBe("111");
    expect(data.anydeskId).toBe("222");
    expect(data.remoteSupportType).toBe("VNC");
  });

  it("supports an on-site visit only", async () => {
    const { service, createTicket } = createService();
    await service.createTicket(admin, ticketInput({
      affectedEmployeeId: "emp-1",
      remoteSupportMethods: ["ON_LOCATION"],
      requesterLocation: "Second floor",
    }));
    const data = createTicket.mock.calls[0][0].data;
    expect(data.remoteSupportMethods).toEqual(["ON_LOCATION"]);
    expect(data.remoteSupportType).toBe("ON_LOCATION");
    expect(data.remoteSupportId).toBeUndefined();
    expect(data.requesterLocation).toBe("Second floor");
  });

  it("supports remote and on-site support combined", async () => {
    const { service, createTicket } = createService();
    await service.createTicket(admin, ticketInput({
      affectedEmployeeId: "emp-1",
      remoteSupportMethods: ["VNC", "ANYDESK", "ON_LOCATION"],
      vncId: "111",
      anydeskId: "222",
    }));
    const data = createTicket.mock.calls[0][0].data;
    expect(data.remoteSupportMethods).toEqual(["VNC", "ANYDESK", "ON_LOCATION"]);
    expect(data.vncId).toBe("111");
    expect(data.anydeskId).toBe("222");
  });

  it("rejects VNC without a VNC ID", async () => {
    const { service } = createService();
    await expect(service.createTicket(admin, ticketInput({
      affectedEmployeeId: "emp-1",
      remoteSupportMethods: ["VNC"],
    }))).rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects AnyDesk without an AnyDesk ID", async () => {
    const { service } = createService();
    await expect(service.createTicket(admin, ticketInput({
      affectedEmployeeId: "emp-1",
      remoteSupportMethods: ["ANYDESK"],
    }))).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe("TicketsService listEmployees", () => {
  it("scopes administrators to their assigned branch and searches multiple fields", async () => {
    const { service, findMany } = createService();
    await service.listEmployees(admin, { search: "emp", take: 25 });
    const where = findMany.mock.calls[0][0].where;
    expect(where.role).toBe(UserRole.EMPLOYEE);
    expect(where.isActive).toBe(true);
    expect(where.branch).toBe("Main");
    expect(where.OR).toEqual(expect.arrayContaining([
      { fullName: { contains: "emp", mode: "insensitive" } },
      { username: { contains: "emp", mode: "insensitive" } },
      { verifiedEmail: { contains: "emp", mode: "insensitive" } },
      { id: { equals: "emp" } },
    ]));
  });

  it("scopes managers to their managed branches", async () => {
    const { service, findMany } = createService();
    const multiManager = { ...manager, managedBranches: ["Main", "Second"] };
    await service.listEmployees(multiManager, {});
    const where = findMany.mock.calls[0][0].where;
    expect(where.branch).toEqual({ in: ["Main", "Second"] });
  });

  it("returns no results when a manager requests an out-of-scope branch", async () => {
    const { service, findMany } = createService();
    const result = await service.listEmployees(manager, { branch: "Forbidden branch" });
    expect(result.data).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("does not add a branch filter for super administrators", async () => {
    const { service, findMany } = createService();
    const superAdmin = { ...admin, role: UserRole.SUPER_ADMIN, branch: null };
    await service.listEmployees(superAdmin, {});
    const where = findMany.mock.calls[0][0].where;
    expect(where.branch).toBeUndefined();
  });

  it("requires ticket creation permission", async () => {
    const { service } = createService();
    const viewer = { ...employee, permissions: ["tickets.view"] };
    await expect(service.listEmployees(viewer, {})).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("blocks self-service employees from the staff employee lookup", async () => {
    const { service } = createService();
    const selfService = { ...employee, permissions: ["tickets.create", "tickets.view"] };
    await expect(service.listEmployees(selfService, {})).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe("CreateTicketDto validation", () => {
  const validateDto = (input: Record<string, unknown>) =>
    validate(plainToInstance(CreateTicketDto, input));

  it("rejects missing required fields", async () => {
    const errors = await validateDto({});
    const props = errors.map((error) => error.property);
    expect(props).toEqual(expect.arrayContaining(["title", "description", "category"]));
  });

  it("accepts a minimal valid payload with an omitted optional email", async () => {
    const errors = await validateDto({
      title: "Printer issue",
      description: "Printer is jammed and not responding",
      category: "HARDWARE",
    });
    expect(errors).toHaveLength(0);
  });

  it("rejects an invalid reportedVia value", async () => {
    const errors = await validateDto({
      title: "Printer issue",
      description: "Printer is jammed and not responding",
      category: "HARDWARE",
      reportedVia: "Email",
    });
    expect(errors.map((error) => error.property)).toContain("reportedVia");
  });

  it("allows an explicit empty email to clear contact information", async () => {
    const errors = await validateDto({
      title: "Printer issue",
      description: "Printer is jammed and not responding",
      category: "HARDWARE",
      requesterEmail: "",
    });
    expect(errors).toHaveLength(0);
  });

  it("rejects an invalid email address", async () => {
    const errors = await validateDto({
      title: "Printer issue",
      description: "Printer is jammed and not responding",
      category: "HARDWARE",
      requesterEmail: "not-an-email",
    });
    expect(errors.map((error) => error.property)).toContain("requesterEmail");
  });
});
