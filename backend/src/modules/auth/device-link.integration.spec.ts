import { createHash, randomUUID } from "crypto";
import { Module, ValidationPipe } from "@nestjs/common";
import { NestFactory, Reflector } from "@nestjs/core";
import { PrismaClient, UserRole } from "@prisma/client";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../common/prisma/prisma.service";
import { InventoryService } from "../inventory/inventory.service";
import { InventoryController } from "../inventory/inventory.controller";
import { LogsService } from "../logs/logs.service";
import { AuthService } from "./auth.service";
import { AuthenticatedUser } from "./authenticated-user";
import { CpanelArchiveService } from "./cpanel-archive.service";
import { EmailVerificationService } from "./email-verification.service";
import { AuthGuard } from "./auth.guard";
import { RolesGuard } from "./roles.guard";
import { SESSION_COOKIE } from "./auth.constants";

const describeDatabase = process.env.CPANEL_CSV_INTEGRATION_TEST === "1" ? describe : describe.skip;

describeDatabase("verified device linking with PostgreSQL", () => {
  it("links imported pending devices only after verification, and on reactivation", async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (!["postgres", "localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname)) {
      throw new Error("Integration test requires an explicitly local database host");
    }
    const prisma = new PrismaClient();
    const rollback = new Error("rollback test transaction");
    try {
      await expect(prisma.$transaction(async (tx) => {
        const id = randomUUID();
        const email = `${id}@example.test`;
        const crossBranchEmail = `cross-${id}@different.test`;
        const branch = `test-${id}`;
        const employeeBranch = `employee-${id}`;
        const deviceDomain = `device-${id}.local`;
        const admin: AuthenticatedUser = {
          id: "test-admin", username: "admin", fullName: "Admin", phone: null,
          department: null, role: UserRole.SUPER_ADMIN, branch: null, managedBranches: [], permissions: [],
        };
        const db = {
          ...tx,
          $executeRaw: tx.$executeRaw.bind(tx),
          $transaction: async (callback: (transaction: typeof tx) => unknown) => callback(tx),
        } as unknown as PrismaService;
        const mail = { sendRegistrationCode: jest.fn(async (_email: string, _code: string) => undefined) };
        const logs = { audit: jest.fn(), safeRecord: jest.fn(async () => undefined) };
        const config = { get: jest.fn(() => "a-test-secret-with-at-least-32-characters") };
        const auth = new AuthService(db, config as unknown as ConfigService,
          logs as unknown as LogsService, mail as unknown as EmailVerificationService);
        const archive = new CpanelArchiveService(db);
        const inventory = new InventoryService(db);
        await tx.branch.create({ data: { name: branch, normalizedName: branch.toLocaleLowerCase("en-US") } });
        await tx.branch.create({ data: { name: employeeBranch, normalizedName: employeeBranch.toLocaleLowerCase("en-US") } });
        await archive.importCsv(admin, {
          originalname: "accounts.csv",
          buffer: Buffer.from(`email\n${email}\n${crossBranchEmail}\n`),
        });
        const device = await tx.device.create({
          data: { computerName: `TEST-${id}`, formFactor: "PC", domain: "other.local" },
        });
        const adminAccount = await tx.adminAccount.create({ data: {
          id: randomUUID(), username: `admin-${id}`, role: UserRole.SUPER_ADMIN,
        } });
        const token = randomUUID();
        await tx.adminSession.create({ data: {
          adminId: adminAccount.id, tokenHash: createHash("sha256").update(token).digest("hex"),
          expiresAt: new Date(Date.now() + 60_000),
        } });
        const otherAdmin = await tx.adminAccount.create({ data: {
          id: randomUUID(), username: `branchadmin-${id}`, role: UserRole.ADMIN, branch,
        } });
        const branchToken = randomUUID();
        await tx.adminSession.create({ data: {
          adminId: otherAdmin.id, tokenHash: createHash("sha256").update(branchToken).digest("hex"),
          expiresAt: new Date(Date.now() + 60_000),
        } });
        await tx.branchPattern.create({ data: {
          source: "DOMAIN", pattern: deviceDomain, branch, createdById: otherAdmin.id,
        } });
        const newDeviceDomain = `new-device-${id}.local`;
        await tx.branchPattern.create({ data: {
          source: "DOMAIN", pattern: newDeviceDomain, branch: employeeBranch, createdById: otherAdmin.id,
        } });
        const branchDevice = await tx.device.create({ data: {
          computerName: `BRANCH-${id}`, formFactor: "PC", domain: deviceDomain,
        } });
        const crossBranchEmployee = await tx.adminAccount.create({ data: {
          id: randomUUID(), username: crossBranchEmail, verifiedEmail: crossBranchEmail,
          role: UserRole.EMPLOYEE, isActive: true, branch: employeeBranch,
        } });
        const employeeToken = randomUUID();
        await tx.adminSession.create({ data: {
          adminId: crossBranchEmployee.id, tokenHash: createHash("sha256").update(employeeToken).digest("hex"),
          expiresAt: new Date(Date.now() + 60_000),
        } });
        @Module({
          controllers: [InventoryController],
          providers: [{ provide: InventoryService, useValue: inventory }, RolesGuard],
        })
        class TestInventoryModule {}
        const app = await NestFactory.create(TestInventoryModule, { logger: false });
        app.useGlobalGuards(new AuthGuard(app.get(Reflector), db));
        app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
        await app.listen(0, "127.0.0.1");
        try {
          const base = await app.getUrl();
          const headers = { "Content-Type": "application/json", Cookie: `${SESSION_COOKIE}=${token}` };
          const barcode = `DEV-${String(device.barcodeNumber).padStart(6, "0")}`;
          expect((await fetch(`${base}/inventory/barcode/${barcode}`)).status).toBe(401);
          expect((await fetch(`${base}/inventory/barcode/${barcode}`, {
            headers: { Cookie: `${SESSION_COOKIE}=${employeeToken}` },
          })).status).toBe(403);
          const barcodeResponse = await fetch(`${base}/inventory/barcode/${barcode}`, { headers });
          expect(barcodeResponse.status).toBe(200);
          expect(await barcodeResponse.json()).toEqual({ id: device.id });
          const detailResponse = await fetch(`${base}/inventory/${device.id}`, { headers });
          expect(detailResponse.status).toBe(200);
          expect(await detailResponse.json()).toMatchObject({ barcodeNumber: device.barcodeNumber });
          const unauthenticated = await fetch(`${base}/inventory/${device.id}/assignment-email`, {
            method: "PUT", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ assignedEmail: email }),
          });
          expect(unauthenticated.status).toBe(401);
          const employeeAssignment = await fetch(`${base}/inventory/${device.id}/assignment-email`, {
            method: "PUT",
            headers: { "Content-Type": "application/json", Cookie: `${SESSION_COOKIE}=${employeeToken}` },
            body: JSON.stringify({ assignedEmail: email }),
          });
          expect(employeeAssignment.status).toBe(403);
          const outOfBranch = await fetch(`${base}/inventory/${device.id}/assignment-email`, {
            method: "PUT",
            headers: { "Content-Type": "application/json", Cookie: `${SESSION_COOKIE}=${branchToken}` },
            body: JSON.stringify({ assignedEmail: email }),
          });
          expect(outOfBranch.status).toBe(200);
          expect(await outOfBranch.json()).toMatchObject({ assignedEmail: email, ownerId: null });
          const devicesAcrossBranches = await fetch(`${base}/inventory?computerName=${id}`, {
            headers: { Cookie: `${SESSION_COOKIE}=${branchToken}` },
          });
          expect(devicesAcrossBranches.status).toBe(200);
          const listed = await devicesAcrossBranches.json() as { data: Array<{ id: string }> };
          expect(listed.data.map((item) => item.id)).toEqual(expect.arrayContaining([device.id, branchDevice.id]));
          const filtered = await fetch(`${base}/inventory?computerName=${id}&branch=${branch}`, {
            headers: { Cookie: `${SESSION_COOKIE}=${branchToken}` },
          });
          expect(filtered.status).toBe(200);
          const filteredDevices = await filtered.json() as { data: Array<{ id: string }> };
          expect(filteredDevices.data.map((item) => item.id)).toContain(branchDevice.id);
          expect(filteredDevices.data.map((item) => item.id)).not.toContain(device.id);
          const crossBranchAssignment = await fetch(`${base}/inventory/${branchDevice.id}/assignment-email`, {
            method: "PUT",
            headers: { "Content-Type": "application/json", Cookie: `${SESSION_COOKIE}=${branchToken}` },
            body: JSON.stringify({ assignedEmail: crossBranchEmail }),
          });
          expect(crossBranchAssignment.status).toBe(200);
          expect(await crossBranchAssignment.json()).toMatchObject({
            assignedEmail: crossBranchEmail, ownerId: crossBranchEmployee.id,
          });
          const crossBranchActor: AuthenticatedUser = {
            id: crossBranchEmployee.id, username: crossBranchEmail, fullName: crossBranchEmployee.fullName,
            phone: null, department: null, role: UserRole.EMPLOYEE, branch: employeeBranch, managedBranches: [], permissions: [],
          };
          expect((await inventory.myEquipment(crossBranchActor)).devices.data.map((item) => item.id))
            .toContain(branchDevice.id);
          expect(await tx.applicationLog.count({
            where: { userId: otherAdmin.id, message: "Device email assignment changed" },
          })).toBe(2);
          const inventoryPayload = {
            computerName: branchDevice.computerName, domain: newDeviceDomain, formFactor: "PC" as const,
            computerManufacturer: "Lenovo",
            computerModel: "ThinkCentre M920",
            computerSerialNumber: `SN-${id}`,
            cpu: { model: "test", cores: 1, threads: 1, clockSpeedMhz: 1, architecture: "test" },
            motherboard: { manufacturer: "test", model: "test" },
            ramModules: [], disks: [], software: [],
          };
          const [sequenceBefore] = await tx.$queryRaw<Array<{ value: number }>>`
            SELECT currval(pg_get_serial_sequence('"Device"', 'barcodeNumber'))::integer AS value
          `;
          await inventory.ingest(inventoryPayload, tx);
          await inventory.ingest(inventoryPayload, tx);
          const [sequenceAfter] = await tx.$queryRaw<Array<{ value: number }>>`
            SELECT currval(pg_get_serial_sequence('"Device"', 'barcodeNumber'))::integer AS value
          `;
          expect(sequenceAfter.value).toBe(sequenceBefore.value);
          const ingestedBranchDevice = await tx.device.findUniqueOrThrow({ where: { id: branchDevice.id } });
          expect(ingestedBranchDevice.barcodeNumber).toBe(branchDevice.barcodeNumber);
          expect(ingestedBranchDevice.computerSerialNumber).toBe(`SN-${id}`.toUpperCase());
          expect(ingestedBranchDevice.linkedAssetId).toBeTruthy();
          const autoLinkedAsset = await tx.trackedAsset.findUniqueOrThrow({
            where: { id: ingestedBranchDevice.linkedAssetId! },
          });
          expect(autoLinkedAsset.assetCode).toMatch(/^PC-\d{6}$/);
          expect(autoLinkedAsset.manufacturerSerialNumber).toBe(`SN-${id}`.toUpperCase());
          expect(autoLinkedAsset.modelName).toBe("ThinkCentre M920");
          const newInventoryPayload = { ...inventoryPayload, computerName: `NEW-${id}` };
          await inventory.ingest(newInventoryPayload, tx);
          const createdDevice = await tx.device.findUniqueOrThrow({ where: { computerName: newInventoryPayload.computerName } });
          expect(createdDevice.barcodeNumber).toBeGreaterThan(0);
          expect(createdDevice.barcodeNumber).not.toBe(device.barcodeNumber);
          expect(createdDevice.linkedAssetId).toBe(ingestedBranchDevice.linkedAssetId);
          await inventory.ingest(newInventoryPayload, tx);
          expect((await tx.device.findUniqueOrThrow({ where: { id: createdDevice.id } })).barcodeNumber)
            .toBe(createdDevice.barcodeNumber);
          const [sequenceAfterNewDevice] = await tx.$queryRaw<Array<{ value: number }>>`
            SELECT currval(pg_get_serial_sequence('"Device"', 'barcodeNumber'))::integer AS value
          `;
          expect(sequenceAfterNewDevice.value).toBe(createdDevice.barcodeNumber);
          const noSerialPayload = {
            ...inventoryPayload,
            computerName: `NO-SERIAL-${id}`,
            computerSerialNumber: undefined,
          };
          await inventory.ingest(noSerialPayload, tx);
          const noSerialDevice = await tx.device.findUniqueOrThrow({ where: { computerName: noSerialPayload.computerName } });
          expect(noSerialDevice.linkedAssetId).toBeNull();
          const movementResponse = await fetch(`${base}/inventory/${branchDevice.id}/movements?take=1`, {
            headers: { Cookie: `${SESSION_COOKIE}=${branchToken}` },
          });
          expect(movementResponse.status).toBe(200);
          const firstPage = await movementResponse.json() as {
            data: Array<{ type: string; previousBranch: string | null; newBranch: string | null }>;
            nextCursor: string | null;
          };
          expect(firstPage.data).toHaveLength(1);
          expect(firstPage.nextCursor).toBeTruthy();
          const secondPage = await fetch(`${base}/inventory/${branchDevice.id}/movements?take=1&cursor=${firstPage.nextCursor}`, {
            headers: { Cookie: `${SESSION_COOKIE}=${branchToken}` },
          });
          const second = await secondPage.json() as {
            data: Array<{ type: string; previousEmail: string | null; newEmail: string | null; actorId: string | null }>;
            nextCursor: string | null;
          };
          expect(secondPage.status).toBe(200);
          expect([...firstPage.data, ...second.data]).toEqual(expect.arrayContaining([
            expect.objectContaining({ type: "BRANCH", previousBranch: branch, newBranch: employeeBranch }),
            expect.objectContaining({
              type: "ASSIGNMENT", previousEmail: null, newEmail: crossBranchEmail, actorId: otherAdmin.id,
            }),
          ]));
          expect(second.nextCursor).toBeNull();
          const employeeHistory = await fetch(`${base}/inventory/${branchDevice.id}/movements`, {
            headers: { Cookie: `${SESSION_COOKIE}=${employeeToken}` },
          });
          expect(employeeHistory.status).toBe(403);
          const branchHeaders = { "Content-Type": "application/json", Cookie: `${SESSION_COOKIE}=${branchToken}` };
          for (let attempt = 0; attempt < 2; attempt++) {
            const reassignment = await fetch(`${base}/inventory/${branchDevice.id}/assignment-email`, {
              method: "PUT", headers: branchHeaders, body: JSON.stringify({ assignedEmail: email }),
            });
            expect(reassignment.status).toBe(200);
          }
          const removal = await fetch(`${base}/inventory/${branchDevice.id}/owner`, {
            method: "PUT", headers: branchHeaders, body: JSON.stringify({ ownerId: null }),
          });
          expect(removal.status).toBe(200);
          const movements = await tx.deviceMovement.findMany({
            where: { deviceId: branchDevice.id, type: "ASSIGNMENT" },
          });
          expect(movements).toHaveLength(3);
          expect(movements).toEqual(expect.arrayContaining([
            expect.objectContaining({ previousEmail: crossBranchEmail, newEmail: email }),
            expect.objectContaining({ previousEmail: email, newEmail: null }),
          ]));
          const unknownEmail = await fetch(`${base}/inventory/${device.id}/assignment-email`, {
            method: "PUT", headers, body: JSON.stringify({ assignedEmail: `missing-${id}@example.test` }),
          });
          expect(unknownEmail.status).toBe(404);
          const response = await fetch(`${base}/inventory/${device.id}/assignment-email`, {
            method: "PUT", headers, body: JSON.stringify({ assignedEmail: email }),
          });
          expect(response.status).toBe(200);
          expect(await response.json()).toMatchObject({ assignedEmail: email, ownerId: null });
          expect(await tx.applicationLog.count({
            where: { userId: adminAccount.id, message: "Device email assignment changed" },
          })).toBe(1);
        } finally {
          await app.close();
        }
        const otherOwner = await tx.adminAccount.create({ data: {
          id: randomUUID(), username: `other-${id}@example.test`, role: "EMPLOYEE", branch,
        } });
        const alreadyOwned = await tx.device.create({ data: {
          computerName: `OWNED-${id}`, formFactor: "PC", assignedEmail: email, ownerId: otherOwner.id,
        } });
        await auth.requestRegistrationCode({ email });
        const code = mail.sendRegistrationCode.mock.calls[0][1];
        await expect(auth.completeRegistration({
          email, code: "bad-code", fullName: "Employee", password: "a-secure-password-123",
          branch, department: "IT",
        })).rejects.toMatchObject({ status: 401 });
        expect((await tx.device.findUniqueOrThrow({ where: { id: device.id } })).ownerId).toBeNull();
        const result = await auth.completeRegistration({
          email, code, fullName: "Employee", password: "a-secure-password-123", branch, department: "IT",
        });
        const actor: AuthenticatedUser = {
          id: result.account.id, username: email, fullName: "Employee", phone: null,
          department: "IT", role: UserRole.EMPLOYEE, branch, managedBranches: [], permissions: [],
        };
        expect((await tx.device.findUniqueOrThrow({ where: { id: device.id } })))
          .toMatchObject({ ownerId: actor.id, assignedEmail: email });
        expect((await tx.device.findUniqueOrThrow({ where: { id: alreadyOwned.id } })).ownerId).toBe(otherOwner.id);
        expect((await inventory.myEquipment(actor)).devices.data.map((item) => item.id)).toContain(device.id);

        await tx.adminAccount.update({ where: { id: actor.id }, data: { isActive: false } });
        const pending = await tx.device.create({
          data: { computerName: `PENDING-${id}`, formFactor: "PC", assignedEmail: email },
        });
        await auth.updateUser(admin, actor.id, { isActive: true });
        expect((await tx.device.findUniqueOrThrow({ where: { id: pending.id } })).ownerId).toBe(actor.id);
        const devices = (await inventory.myEquipment(actor)).devices.data.map((item) => item.id);
        expect(devices).toEqual(expect.arrayContaining([device.id, pending.id]));

        const unverifiedEmail = `unverified-${id}@example.test`;
        const unverified = await tx.adminAccount.create({ data: {
          id: randomUUID(), username: unverifiedEmail, role: "EMPLOYEE", isActive: false, branch,
        } });
        const unverifiedDevice = await tx.device.create({
          data: { computerName: `UNVERIFIED-${id}`, formFactor: "PC", assignedEmail: unverifiedEmail },
        });
        await auth.updateUser(admin, unverified.id, { isActive: true });
        expect((await tx.device.findUniqueOrThrow({ where: { id: unverifiedDevice.id } })).ownerId).toBeNull();
        await auth.updateUser(admin, actor.id, { username: `changed-${id}@example.test` });
        expect((await tx.adminAccount.findUniqueOrThrow({ where: { id: actor.id } })).verifiedEmail).toBeNull();
        throw rollback;
      }, { timeout: 30000 })).rejects.toBe(rollback);
    } finally {
      await prisma.$disconnect();
    }
  });
});
