import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { BranchPatternSource, DiskType, Prisma, UserRole } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { DeviceComponentDto } from "./dto/device-component.dto";
import { InventoryPayloadDto } from "./dto/inventory-payload.dto";
import { BranchPatternDto } from "./dto/branch-pattern.dto";
import { UpdateBranchDto } from "./dto/update-branch.dto";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { isEmail } from "class-validator";

type ComponentSnapshot = Prisma.InputJsonObject;

@Injectable()
export class InventoryService {
  private readonly logger = new Logger(InventoryService.name);

  constructor(
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Full update or creation of a device inventory report from the Windows Agent.
   * Runs as a single transaction so a partial failure never leaves the
   * device in a half-updated state.
   */
  async ingest(payload: InventoryPayloadDto, transaction?: Prisma.TransactionClient) {
    const upsertInventory = async (tx: Prisma.TransactionClient) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${payload.computerName}, 0))`;
      const previous = await tx.$queryRaw<Array<{
        id: string; computerName: string; domain: string | null; formFactor: string | null;
        linkedAssetId: string | null;
      }>>`
        SELECT "id", "computerName", "domain", "formFactor"::text, "linkedAssetId"
        FROM "Device" WHERE "computerName" = ${payload.computerName} FOR UPDATE
      `;
      const computerManufacturer = payload.computerManufacturer?.trim() || null;
      const computerModel = payload.computerModel?.trim() || null;
      const computerSerialNumber = this.normalizeManufacturerSerial(payload.computerSerialNumber);
      const dev = previous.length === 0
        ? await tx.device.create({
          data: {
            computerName: payload.computerName,
            computerManufacturer,
            computerModel,
            computerSerialNumber,
            loggedInUser: payload.loggedInUser,
            osName: payload.osName,
            osVersion: payload.osVersion,
            osBuild: payload.osBuild,
            domain: payload.domain,
            ipAddresses: payload.ipAddresses ?? [],
            formFactor: payload.formFactor,
          },
        })
        : await tx.device.update({
          where: { id: previous[0].id },
          data: {
            computerManufacturer,
            computerModel,
            computerSerialNumber,
            loggedInUser: payload.loggedInUser,
            osName: payload.osName,
            osVersion: payload.osVersion,
            osBuild: payload.osBuild,
            domain: payload.domain,
            ...(payload.ipAddresses !== undefined ? { ipAddresses: payload.ipAddresses } : {}),
            formFactor: payload.formFactor,
            lastSeenAt: new Date(),
          },
        });

      const rules = await tx.branchPattern.findMany({ orderBy: [{ pattern: "desc" }] });
      const old = previous[0];
      if (old && old.domain !== dev.domain && ["PC", "LAPTOP"].includes(dev.formFactor ?? "")) {
        const previousBranch = this.resolveBranch(old, rules);
        const newBranch = this.resolveBranch(dev, rules);
        if (previousBranch !== newBranch) {
          await tx.deviceMovement.create({ data: {
            deviceId: dev.id, computerName: dev.computerName, type: "BRANCH",
            source: "INVENTORY", previousBranch, newBranch,
          } });
        }
      }

      await tx.cpuInfo.upsert({
        where: { deviceId: dev.id },
        create: { deviceId: dev.id, ...payload.cpu },
        update: { ...payload.cpu },
      });

      await tx.motherboardInfo.upsert({
        where: { deviceId: dev.id },
        create: { deviceId: dev.id, ...payload.motherboard },
        update: { ...payload.motherboard },
      });

      // Replace-all strategy for collection children (simplest correctness
      // guarantee for a "current snapshot" model)
      await tx.ramModule.deleteMany({ where: { deviceId: dev.id } });
      if (payload.ramModules?.length) {
        await tx.ramModule.createMany({
          data: payload.ramModules.map((r) => ({ deviceId: dev.id, ...r })),
        });
      }

      await tx.diskDrive.deleteMany({ where: { deviceId: dev.id } });
      if (payload.disks?.length) {
        await tx.diskDrive.createMany({
          data: payload.disks.map((d) => ({
            deviceId: dev.id,
            type: d.type as DiskType,
            serialNumber: d.serialNumber,
            totalSpaceGb: d.totalSpaceGb,
            freeSpaceGb: d.freeSpaceGb,
          })),
        });
      }

      if (payload.components !== undefined) {
        const manualComponents = await tx.deviceComponent.findMany({
          where: { deviceId: dev.id, source: "MANUAL" },
          select: { category: true, name: true },
        });
        const manualComponentKeys = new Set(
          manualComponents.map(
            (component) =>
              `${component.category.toLowerCase()}\u0000${component.name.toLowerCase()}`,
          ),
        );

        await tx.deviceComponent.deleteMany({
          where: { deviceId: dev.id, source: "INVENTORY" },
        });

        const discoveredComponents = payload.components.filter((component) => {
          const key = `${component.category.trim().toLowerCase()}\u0000${component.name.trim().toLowerCase()}`;
          return !manualComponentKeys.has(key);
        });
        if (discoveredComponents.length) {
          await tx.deviceComponent.createMany({
            data: discoveredComponents.map((component) => ({
              deviceId: dev.id,
              ...this.normalizeComponent(component),
              source: "INVENTORY",
            })),
          });
        }
      }

      await tx.installedSoftware.deleteMany({ where: { deviceId: dev.id } });
      if (payload.software?.length) {
        await tx.installedSoftware.createMany({
          data: payload.software.map((item) => ({
            deviceId: dev.id,
            name: item.name,
            version: item.version,
            publisher: item.publisher,
            installDate: this.parseInstallDate(item.installDate),
          })),
        });
      }

      if (payload.gitConfig) {
        await tx.gitConfig.upsert({
          where: { deviceId: dev.id },
          create: { deviceId: dev.id, ...payload.gitConfig },
          update: { ...payload.gitConfig },
        });
      }

      await this.syncTrackedAssetForDevice(tx, dev, previous[0]?.linkedAssetId ?? null, {
        model: computerModel,
        serial: computerSerialNumber,
        branch: this.resolveBranch(dev, rules),
      });

      return dev;
    };
    const device = transaction
      ? await upsertInventory(transaction)
      : await this.prisma.$transaction(upsertInventory);

    this.logger.log(`Ingested inventory for ${device.computerName}`);
    return { deviceId: device.id, status: "ok" };
  }

  private normalizeManufacturerSerial(value?: string | null) {
    const serial = value?.trim().toUpperCase() ?? "";
    return serial || null;
  }

  private async resolveManagedDeviceAssetType(
    tx: Prisma.TransactionClient,
    formFactor: string | null = null,
  ) {
    const laptopType = formFactor === "LAPTOP"
      ? await tx.assetTypeOption.findUnique({
          where: { id: "LAPTOP" },
          select: { id: true, codePrefix: true },
        })
      : null;
    const type = laptopType ?? await tx.assetTypeOption.findUnique({
      where: { id: "PC" },
      select: { id: true, codePrefix: true },
    }) ?? await tx.assetTypeOption.findUnique({
      where: { id: "OTHER" },
      select: { id: true, codePrefix: true },
    });
    if (!type) throw new BadRequestException("No asset type is configured for managed devices");
    return type;
  }

  private async syncTrackedAssetForDevice(
    tx: Prisma.TransactionClient,
    device: { id: string; computerName: string; formFactor: string | null },
    linkedAssetId: string | null,
    input: { model: string | null; serial: string | null; branch: string | null },
  ) {
    const modelName = input.model || device.computerName;
    const serial = input.serial;
    const branch = input.branch;
    const defaultLocation = branch || "غير محدد";

    const linkedAsset = linkedAssetId
      ? await tx.trackedAsset.findUnique({
          where: { id: linkedAssetId },
          select: { id: true, modelName: true, manufacturerSerialNumber: true },
        })
      : null;

    const serialMatches = serial
      ? await tx.trackedAsset.findMany({
          where: { manufacturerSerialNumber: serial },
          select: { id: true, device: { select: { id: true } } },
        })
      : [];
    const caseInsensitiveSerialMatches = serial && serialMatches.length === 0
      ? await tx.trackedAsset.findMany({
          where: { manufacturerSerialNumber: { equals: serial, mode: "insensitive" } },
          select: { id: true, device: { select: { id: true } } },
        })
      : serialMatches;
    const serialMatchSet = new Set(caseInsensitiveSerialMatches.map((asset) => asset.id));
    const serialCandidates = [...serialMatchSet].map((id) => ({ id }));
    const matchedAssetId = serialCandidates.length === 1 ? serialCandidates[0].id : null;

    if (linkedAsset) {
      await tx.trackedAsset.update({
        where: { id: linkedAsset.id },
        data: {
          modelName,
          manufacturerSerialNumber: serial ?? linkedAsset.manufacturerSerialNumber,
        },
      });
      return;
    }

    if (serial && serialCandidates.length > 1) {
      await tx.applicationLog.create({
        data: {
          level: "WARNING",
          source: "BACKEND",
          message: "Managed device asset link requires manual review",
          details: {
            deviceId: device.id,
            computerName: device.computerName,
            manufacturerSerialNumber: serial,
            matchingAssetIds: serialCandidates.map((asset) => asset.id),
          },
        },
      });
      return;
    }

    if (matchedAssetId) {
      const matchedAsset = caseInsensitiveSerialMatches.find((asset) => asset.id === matchedAssetId) ?? null;
      if (matchedAsset?.device && matchedAsset.device.id !== device.id) {
        await tx.device.update({
          where: { id: matchedAsset.device.id },
          data: { linkedAssetId: null },
        });
      }

      await tx.device.update({
        where: { id: device.id },
        data: { linkedAssetId: matchedAssetId },
      });
      await tx.trackedAsset.update({
        where: { id: matchedAssetId },
        data: { modelName, manufacturerSerialNumber: serial },
      });
      return;
    }

    if (!serial || !["PC", "LAPTOP"].includes(device.formFactor ?? "")) return;

    const type = await this.resolveManagedDeviceAssetType(tx, device.formFactor);
    const counter = await tx.assetCodeCounter.upsert({
      where: { type: type.id },
      create: { type: type.id, lastNumber: 1 },
      update: { lastNumber: { increment: 1 } },
    });
    const assetCode = `${type.codePrefix}-${String(counter.lastNumber).padStart(6, "0")}`;
    const created = await tx.trackedAsset.create({
      data: {
        assetCode,
        type: type.id,
        modelName,
        serialNumber: assetCode,
        manufacturerSerialNumber: serial,
        location: defaultLocation,
        branch,
        createdByName: "Windows Agent",
        locationHistory: {
          create: {
            toLocation: defaultLocation,
            toDepartment: null,
            toEmployeeName: null,
            toEmployeeEmail: null,
            changedByName: "Windows Agent",
          },
        },
      },
      select: { id: true },
    });
    await tx.device.update({
      where: { id: device.id },
      data: { linkedAssetId: created.id },
    });
  }

  private parseInstallDate(value?: string): Date | undefined {
    if (!value) return undefined;

    const compactDate = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
    const date = compactDate
      ? new Date(
          Date.UTC(
            Number(compactDate[1]),
            Number(compactDate[2]) - 1,
            Number(compactDate[3]),
          ),
        )
      : new Date(value);

    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException(`Invalid software install date: ${value}`);
    }

    if (
      compactDate &&
      (date.getUTCFullYear() !== Number(compactDate[1]) ||
        date.getUTCMonth() !== Number(compactDate[2]) - 1 ||
        date.getUTCDate() !== Number(compactDate[3]))
    ) {
      throw new BadRequestException(`Invalid software install date: ${value}`);
    }

    return date;
  }

  async listDevices(
    params: {
      skip?: number;
      take?: number;
      softwareName?: string;
      computerName?: string;
      branch?: string;
      role?: UserRole;
      actorBranch?: string | null;
    } = {},
  ) {
    const softwareName = params.softwareName?.trim();
    const computerName = params.computerName?.trim();
    const branch = params.branch;
    const rules = await this.prisma.branchPattern.findMany({
      orderBy: [{ pattern: "desc" }],
    });
    const filters: Prisma.DeviceWhereInput[] = [];
    if (computerName) {
      filters.push({ computerName: { contains: computerName, mode: "insensitive" } });
    }
    if (branch) {
      const branchRules = rules.filter((rule) => rule.branch === branch);
      const matchingRules: Prisma.DeviceWhereInput[] = [
        ...branchRules
          .filter((rule) => rule.source === BranchPatternSource.DOMAIN)
          .map((rule) => ({ domain: { contains: rule.pattern, mode: "insensitive" as const } })),
        ...branchRules
          .filter((rule) => rule.source === BranchPatternSource.COMPUTER_NAME)
          .map((rule) => ({
            AND: [
              { OR: [{ domain: null }, { domain: "" }] },
              { computerName: { contains: rule.pattern, mode: "insensitive" as const } },
            ],
          })),
      ];
      if (!matchingRules.length) return { data: [], total: 0 };
      filters.push({ OR: matchingRules });
    }
    const where = filters.length ? { AND: filters } : undefined;
    const include = {
      cpu: true,
      disks: true,
      software: softwareName
        ? { where: { name: { contains: softwareName, mode: "insensitive" as const } } }
        : true,
      owner: { select: { id: true, username: true, fullName: true } },
      linkedAsset: { select: { id: true, assetCode: true } },
    } satisfies Prisma.DeviceInclude;
    const safeSkip = Number.isFinite(params.skip) ? params.skip! : 0;
    const safeTake = Number.isFinite(params.take) ? params.take! : 50;
    const skip = Math.max(safeSkip, 0);
    const take = Math.min(Math.max(safeTake, 1), 100);

    const [devices, total] = await Promise.all([
      this.prisma.device.findMany({
        skip,
        take,
        orderBy: [{ lastSeenAt: "desc" }, { computerName: "asc" }],
        where,
        include,
      }),
      this.prisma.device.count({ where }),
    ]);
    const ownerEmails = [...new Set(devices.flatMap((device) => device.owner ? [device.owner.username] : []))];
    const ownerNames = ownerEmails.length
      ? await this.prisma.cpanelAccount.findMany({
          where: { username: { in: ownerEmails } },
          select: { username: true, displayName: true },
        })
      : [];
    const displayNameByEmail = new Map(
      ownerNames.map(({ username, displayName }) => [username.toLowerCase(), displayName]),
    );
    return {
      data: devices.map((device) => {
        const displayName = device.owner
          ? displayNameByEmail.get(device.owner.username.toLowerCase()) ?? null
          : null;
        return {
          ...device,
          branch: this.resolveBranch(device, rules),
          owner: device.owner
            ? {
                ...device.owner,
                displayName,
                fullName: displayName || device.owner.fullName,
              }
            : null,
        };
      }),
      total,
    };
  }

  async searchAssignmentEmails(search?: string) {
    const term = search?.trim();
    if (!term) return [];
    if (term.length > 254) throw new BadRequestException("Search must not exceed 254 characters");
    const pattern = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
    return this.prisma.$queryRaw<Array<{ username: string; displayName: string | null }>>(Prisma.sql`
      SELECT "username", "displayName"
      FROM "CpanelAccount"
      WHERE "username" ILIKE ${pattern}
      ORDER BY "username" ASC
      LIMIT 10
    `);
  }

  async listAssignableDeviceOwners(_actor: AuthenticatedUser, search?: string) {
    const normalizedSearch = search?.trim();
    if (!normalizedSearch) return [];
    const prefix = `${normalizedSearch.replace(/[\\%_]/g, "\\$&")}%`;
    const accounts = await this.prisma.$queryRaw<Array<{
      id: string;
      username: string;
      fullName: string;
      branch: string | null;
      displayName: string | null;
    }>>(Prisma.sql`
      SELECT account."id", account."username", account."fullName", account."branch",
             email."displayName"
      FROM "CpanelAccount" AS email
      INNER JOIN "AdminAccount" AS account ON account."username" = email."username"
      WHERE email."username" ILIKE ${prefix}
        AND account."role" = ${UserRole.EMPLOYEE}::"UserRole"
      ORDER BY email."username" ASC
      LIMIT 50
    `);
    return accounts.map((account) => ({
      ...account,
      fullName: account.displayName || account.fullName,
    }));
  }

  async assignDeviceEmail(actor: AuthenticatedUser, deviceId: string, input: string) {
    const email = input.trim().toLowerCase();
    return this.prisma.$transaction(async (transaction) => {
      const devices = await transaction.$queryRaw<Array<{
        id: string; computerName: string; formFactor: string | null;
        domain: string | null; ownerId: string | null; assignedEmail: string | null;
      }>>(Prisma.sql`
        SELECT "id", "computerName", "formFactor"::text, "domain", "ownerId", "assignedEmail"
        FROM "Device" WHERE "id" = ${deviceId} FOR UPDATE
      `);
      const device = devices[0];
      if (!device) throw new NotFoundException("Device not found");
      if (!["LAPTOP", "PC"].includes(device.formFactor ?? "")) {
        throw new BadRequestException("Only laptops and PCs can be assigned to an employee");
      }
      const registry = await transaction.cpanelAccount.findUnique({
        where: { username: email }, select: { username: true, displayName: true },
      });
      if (!registry) throw new NotFoundException("Email not found in cPanel Mails");
      const employee = await transaction.adminAccount.findFirst({
        where: {
          username: email, verifiedEmail: email, role: UserRole.EMPLOYEE, isActive: true,
        },
        select: { id: true },
      });
      const ownerId = employee?.id ?? null;
      const result = await transaction.device.update({
        where: { id: deviceId },
        data: { assignedEmail: email, ownerId },
        select: { id: true, assignedEmail: true, ownerId: true },
      });
      if (device.assignedEmail !== email || device.ownerId !== ownerId) {
        await transaction.deviceMovement.create({ data: {
          deviceId, computerName: device.computerName, type: "ASSIGNMENT", source: "MANUAL",
          previousOwnerId: device.ownerId, newOwnerId: ownerId,
          previousEmail: device.assignedEmail, newEmail: email, actorId: actor.id,
        } });
      }
      await transaction.applicationLog.create({
        data: {
          userId: actor.id, level: "INFO", source: "BACKEND", message: "Device email assignment changed",
          details: {
            deviceId, computerName: device.computerName,
            previousEmail: device.assignedEmail, previousOwnerId: device.ownerId,
            assignedEmail: email, ownerId,
          },
        },
      });
      return result;
    });
  }

  async assignDeviceOwner(
    actor: AuthenticatedUser,
    deviceId: string,
    ownerId: string | null,
    displayName?: string,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      const devices = await transaction.$queryRaw<Array<{
        id: string; computerName: string; formFactor: string | null;
        ownerId: string | null; assignedEmail: string | null;
      }>>`
        SELECT "id", "computerName", "formFactor"::text, "ownerId", "assignedEmail"
        FROM "Device" WHERE "id" = ${deviceId} FOR UPDATE
      `;
      const device = devices[0];
      const owner = ownerId
        ? await transaction.adminAccount.findFirst({
            where: {
              id: ownerId,
              role: UserRole.EMPLOYEE,
            },
            select: { id: true, username: true, fullName: true, branch: true },
          })
        : null;
      if (!device) throw new NotFoundException("Device not found");
      if (!["LAPTOP", "PC"].includes(device.formFactor ?? "")) {
        throw new BadRequestException("Only laptops and PCs can be assigned to an employee");
      }
      if (ownerId && !owner) throw new NotFoundException("Employee not found");
      const email = owner && isEmail(owner.username.trim())
        ? owner.username.trim().toLowerCase()
        : null;
      const result = await transaction.device.update({
        where: { id: deviceId },
        data: { ownerId, assignedEmail: email },
        select: {
          id: true,
          owner: { select: { id: true, username: true, fullName: true } },
        },
      });
      if ((device.assignedEmail ?? null) !== email || (device.ownerId ?? null) !== ownerId) {
        await transaction.deviceMovement.create({ data: {
          deviceId, computerName: device.computerName, type: "ASSIGNMENT", source: "MANUAL",
          previousOwnerId: device.ownerId ?? null, newOwnerId: ownerId,
          previousEmail: device.assignedEmail ?? null, newEmail: email, actorId: actor.id,
        } });
      }
      if (owner && displayName?.trim()) {
        await transaction.cpanelAccount.updateMany({
          where: { username: owner.username },
          data: { displayName: displayName.trim() },
        });
      }
      await transaction.applicationLog.create({
        data: {
          userId: actor.id, level: "INFO", source: "BACKEND", message: "Device owner assignment changed",
          details: {
            deviceId, computerName: device.computerName,
            previousEmail: device.assignedEmail ?? null, previousOwnerId: device.ownerId ?? null,
            assignedEmail: email, ownerId,
          },
        },
      });
      return {
        ...result,
        owner: result.owner
          ? { ...result.owner, displayName: displayName?.trim() || null }
          : null,
      };
    });
  }

  async myEquipment(
    actor: AuthenticatedUser,
    params: {
      deviceSkip?: number;
      deviceTake?: number;
      assetSkip?: number;
      assetTake?: number;
    } = {},
  ) {
    const deviceSkip = Math.max(Number.isFinite(params.deviceSkip) ? params.deviceSkip! : 0, 0);
    const assetSkip = Math.max(Number.isFinite(params.assetSkip) ? params.assetSkip! : 0, 0);
    const deviceTake = Math.min(Math.max(Number.isFinite(params.deviceTake) ? params.deviceTake! : 10, 1), 100);
    const assetTake = Math.min(Math.max(Number.isFinite(params.assetTake) ? params.assetTake! : 10, 1), 100);
    const assetWhere: Prisma.TrackedAssetWhereInput = {
      employee: {
        is: { email: { equals: actor.username, mode: "insensitive" } },
      },
    };
    const [devices, deviceTotal, assets, assetTotal] = await Promise.all([
      this.prisma.device.findMany({
        where: { ownerId: actor.id },
        skip: deviceSkip,
        take: deviceTake,
        orderBy: [{ lastSeenAt: "desc" }, { computerName: "asc" }],
        select: {
          id: true,
          computerName: true,
          formFactor: true,
          osName: true,
          osVersion: true,
          lastSeenAt: true,
        },
      }),
      this.prisma.device.count({ where: { ownerId: actor.id } }),
      this.prisma.trackedAsset.findMany({
        where: assetWhere,
        skip: assetSkip,
        take: assetTake,
        orderBy: [{ createdAt: "desc" }, { assetCode: "asc" }],
        select: {
          id: true,
          assetCode: true,
          type: true,
          typeOption: { select: { id: true, nameAr: true, nameEn: true, codePrefix: true } },
          modelName: true,
          serialNumber: true,
          location: true,
          branch: true,
          department: true,
        },
      }),
      this.prisma.trackedAsset.count({ where: assetWhere }),
    ]);

    return {
      devices: { data: devices, total: deviceTotal },
      assets: { data: assets, total: assetTotal },
    };
  }

  async exportDevices(
    branch: string | undefined,
    role: UserRole,
    actorBranch: string | null,
    softwareName?: string,
    computerName?: string,
  ) {
    if (role === UserRole.ADMIN) {
      if (!actorBranch) throw new BadRequestException("Admin account has no assigned branch");
      if (branch && branch !== actorBranch) {
        throw new BadRequestException("Admins can only export devices from their assigned branch");
      }
      branch = actorBranch;
    }
    const rules = await this.prisma.branchPattern.findMany({
      orderBy: [{ pattern: "desc" }],
    });
    const filters: Prisma.DeviceWhereInput[] = [];
    const normalizedComputerName = computerName?.trim();
    const normalizedSoftwareName = softwareName?.trim();
    if (normalizedComputerName) {
      filters.push({
        computerName: { contains: normalizedComputerName, mode: "insensitive" },
      });
    }
    if (normalizedSoftwareName) {
      filters.push({
        software: {
          some: { name: { contains: normalizedSoftwareName, mode: "insensitive" } },
        },
      });
    }
    if (branch) {
      const branchRules = rules.filter((rule) => rule.branch === branch);
      const matchingRules: Prisma.DeviceWhereInput[] = [
        ...branchRules
          .filter((rule) => rule.source === BranchPatternSource.DOMAIN)
          .map((rule) => ({
            domain: { contains: rule.pattern, mode: "insensitive" as const },
          })),
        ...branchRules
          .filter((rule) => rule.source === BranchPatternSource.COMPUTER_NAME)
          .map((rule) => ({
            AND: [
              { OR: [{ domain: null }, { domain: "" }] },
              { computerName: { contains: rule.pattern, mode: "insensitive" as const } },
            ],
          })),
      ];
      if (!matchingRules.length) return [];
      filters.push({ OR: matchingRules });
    }
    const where = filters.length ? { AND: filters } : undefined;
    const include = {
      cpu: true,
      motherboard: true,
      ramModules: true,
      disks: true,
      components: {
        where: { category: { contains: "monitor", mode: "insensitive" } },
        orderBy: [{ category: "asc" }, { name: "asc" }],
      },
    } satisfies Prisma.DeviceInclude;
    const devices: Prisma.DeviceGetPayload<{ include: typeof include }>[] = [];
    const batchSize = 1000;
    for (let skip = 0; ; skip += batchSize) {
      const batch = await this.prisma.device.findMany({
        skip,
        take: batchSize,
        orderBy: { computerName: "asc" },
        where,
        include,
      });
      devices.push(...batch);
      if (batch.length < batchSize) break;
    }
    return devices
      .map((device) => ({ ...device, branch: this.resolveBranch(device, rules) }))
      .filter((device) => !branch || device.branch === branch);
  }

  async listBranchPatterns() {
    return this.prisma.branchPattern.findMany({
      orderBy: [{ branch: "asc" }, { source: "asc" }, { pattern: "asc" }],
    });
  }

  async listBranches(includeInactive = false) {
    return this.prisma.branch.findMany({
      where: includeInactive ? undefined : { isActive: true },
      orderBy: { name: "asc" },
      take: 500,
    });
  }

  async createBranch(name: string) {
    const normalizedName = name.trim();
    if (!normalizedName) throw new BadRequestException("Branch name is required");
    const key = this.branchKey(normalizedName);
    try {
      return await this.prisma.branch.create({
        data: { name: normalizedName, normalizedName: key },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const existing = await this.prisma.branch.findUnique({
          where: { normalizedName: key },
        });
        if (existing && !existing.isActive) {
          return this.prisma.branch.update({
            where: { name: existing.name },
            data: { isActive: true },
          });
        }
        throw new BadRequestException("This branch already exists");
      }
      throw error;
    }
  }

  async updateBranch(name: string, input: UpdateBranchDto) {
    const current = await this.prisma.branch.findUnique({ where: { name } });
    if (!current) throw new NotFoundException("Branch not found");
    const nextName = input.name?.trim();
    if (nextName && nextName !== name) {
      const key = this.branchKey(nextName);
      const existing = await this.prisma.branch.findUnique({ where: { normalizedName: key } });
      if (existing?.isActive) throw new BadRequestException("This branch name already exists");
      return this.prisma.$transaction(async (transaction) => {
        const target = existing
          ? await transaction.branch.update({
            where: { name: existing.name },
            data: { isActive: true },
          })
          : await transaction.branch.create({
            data: { name: nextName, normalizedName: key },
          });
        await transaction.adminAccount.updateMany({
          where: { branch: name },
          data: { branch: target.name },
        });
        await transaction.$executeRaw`
          UPDATE "AdminAccount"
          SET "managedBranches" = array_replace("managedBranches", ${name}, ${target.name})
          WHERE ${name} = ANY("managedBranches")
        `;
        await transaction.branchPattern.updateMany({
          where: { branch: name },
          data: { branch: target.name },
        });
        await transaction.trackedAsset.updateMany({
          where: { branch: name },
          data: { branch: target.name, location: target.name },
        });
        await transaction.branch.update({
          where: { name },
          data: { isActive: false },
        });
        return target;
      });
    }
    return this.prisma.branch.update({
      where: { name },
      data: input.isActive === undefined ? {} : { isActive: input.isActive },
    });
  }

  async deleteBranch(name: string) {
    return this.updateBranch(name, { isActive: false });
  }

  async createBranchPattern(actorId: string, dto: BranchPatternDto) {
    const pattern = dto.pattern.trim();
    const branch = dto.branch.trim();
    if (!pattern || !branch) throw new BadRequestException("Pattern and branch are required");
    const configuredBranch = await this.prisma.branch.findUnique({
      where: { name: branch },
      select: { isActive: true },
    });
    if (!configuredBranch?.isActive) {
      throw new BadRequestException("Select a branch from the configured branch list");
    }
    return this.prisma.branchPattern.create({
      data: { source: dto.source, pattern, branch, createdById: actorId },
    });
  }

  async deleteBranchPattern(id: string) {
    const result = await this.prisma.branchPattern.deleteMany({ where: { id } });
    if (!result.count) throw new NotFoundException("Branch pattern not found");
    return { id, status: "deleted" };
  }

  private resolveBranch(
    device: { domain: string | null; computerName: string },
    rules: Array<{ id: string; source: BranchPatternSource; pattern: string; branch: string }>,
  ) {
    const hasDomain = Boolean(device.domain?.trim());
    const source = hasDomain ? BranchPatternSource.DOMAIN : BranchPatternSource.COMPUTER_NAME;
    const value = (hasDomain ? device.domain : device.computerName)?.toLocaleLowerCase() ?? "";
    const match = rules
      .filter((rule) => rule.source === source && value.includes(rule.pattern.toLocaleLowerCase()))
      .sort((a, b) => b.pattern.length - a.pattern.length || a.id.localeCompare(b.id))[0];
    return match?.branch ?? null;
  }

  private branchKey(value: string) {
    return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
  }

  async deleteDevice(id: string) {
    const result = await this.prisma.device.deleteMany({ where: { id } });
    if (result.count === 0) {
      throw new NotFoundException(`Device ${id} was not found`);
    }
    return { id, status: "deleted" };
  }

  async listDeviceMovements(deviceId: string, cursor?: string, take?: string) {
    const size = take === undefined ? 25 : Number(take);
    if (!Number.isInteger(size) || size < 1 || size > 100) {
      throw new BadRequestException("take must be an integer between 1 and 100");
    }
    if (cursor) {
      const position = await this.prisma.deviceMovement.findUnique({
        where: { id: cursor }, select: { deviceId: true },
      });
      if (!position || position.deviceId !== deviceId) throw new BadRequestException("Invalid movement cursor");
    }
    const rows = await this.prisma.deviceMovement.findMany({
      where: { deviceId },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: size + 1,
    });
    const data = rows.slice(0, size);
    return { data, nextCursor: rows.length > size ? data[data.length - 1].id : null };
  }

  async addDeviceComponent(deviceId: string, dto: DeviceComponentDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.ensureDeviceExists(tx, deviceId);
      const data = this.normalizeComponent(dto);
      const component = await tx.deviceComponent.create({
        data: { deviceId, ...data },
      });

      await tx.deviceComponentHistory.create({
        data: {
          deviceId,
          componentId: component.id,
          componentName: this.componentName(data),
          action: "ADDED",
          newValue: this.componentSnapshot(data),
        },
      });

      return component;
    });
  }

  async updateDeviceComponent(
    deviceId: string,
    componentId: string,
    dto: DeviceComponentDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.deviceComponent.findFirst({
        where: { id: componentId, deviceId },
      });
      if (!current) {
        throw new NotFoundException(`Component ${componentId} was not found`);
      }

      const data = this.normalizeComponent(dto);
      const previousValue = this.componentSnapshot(current);
      const newValue = this.componentSnapshot(data);
      if (JSON.stringify(previousValue) === JSON.stringify(newValue)) {
        return current;
      }

      const component = await tx.deviceComponent.update({
        where: { id: componentId },
        data: { ...data, source: "MANUAL" },
      });
      await tx.deviceComponentHistory.create({
        data: {
          deviceId,
          componentId,
          componentName: this.componentName(data),
          action: "UPDATED",
          previousValue,
          newValue,
        },
      });

      return component;
    });
  }

  async removeDeviceComponent(deviceId: string, componentId: string) {
    return this.prisma.$transaction(async (tx) => {
      const component = await tx.deviceComponent.findFirst({
        where: { id: componentId, deviceId },
      });
      if (!component) {
        throw new NotFoundException(`Component ${componentId} was not found`);
      }

      const previousValue = this.componentSnapshot(component);
      await tx.deviceComponentHistory.create({
        data: {
          deviceId,
          componentId,
          componentName: this.componentName(component),
          action: "REMOVED",
          previousValue,
        },
      });
      await tx.deviceComponent.delete({ where: { id: componentId } });

      return { id: componentId, status: "deleted" };
    });
  }

  private async ensureDeviceExists(
    tx: Prisma.TransactionClient,
    deviceId: string,
  ) {
    const device = await tx.device.findUnique({
      where: { id: deviceId },
      select: { id: true },
    });
    if (!device) {
      throw new NotFoundException(`Device ${deviceId} was not found`);
    }
  }

  private normalizeComponent(dto: DeviceComponentDto) {
    const category = dto.category.trim();
    const name = dto.name.trim();
    if (!category || !name) {
      throw new BadRequestException("Component category and name are required");
    }

    const specifications: Record<string, string> = {};
    const entries = Object.entries(dto.specifications ?? {});
    if (entries.length > 30) {
      throw new BadRequestException("A component can have at most 30 specifications");
    }
    for (const [rawKey, rawValue] of entries) {
      if (typeof rawKey !== "string" || typeof rawValue !== "string") {
        throw new BadRequestException("Component specifications must be text values");
      }
      const key = rawKey.trim();
      const value = rawValue.trim();
      if (!key || key.length > 80 || value.length > 500) {
        throw new BadRequestException("Component specification names or values are invalid");
      }
      if (value) specifications[key] = value;
    }

    return {
      category,
      name,
      manufacturer: dto.manufacturer?.trim() || null,
      model: dto.model?.trim() || null,
      sizeInches: dto.sizeInches != null && dto.sizeInches > 0
        ? dto.sizeInches
        : null,
      details: dto.details?.trim() || null,
      specifications,
    };
  }

  private componentSnapshot(value: {
    category: string;
    name: string;
    manufacturer?: string | null;
    model?: string | null;
    sizeInches?: number | null;
    details?: string | null;
    specifications?: Prisma.JsonValue;
  }): ComponentSnapshot {
    return {
      category: value.category,
      name: value.name,
      manufacturer: value.manufacturer ?? null,
      model: value.model ?? null,
      sizeInches: value.sizeInches ?? null,
      details: value.details ?? null,
      specifications: value.specifications ?? {},
    };
  }

  private componentName(value: { category: string; name: string }) {
    return `${value.category} / ${value.name}`;
  }

  async resolveDeviceBarcode(code: string) {
    const normalized = code.trim().toUpperCase();
    const match = /^DEV-([0-9]{6,10})$/i.exec(normalized);
    const number = match ? Number(match[1]) : 0;
    if (Number.isSafeInteger(number) && number >= 1 && number <= 2147483647 &&
        `DEV-${String(number).padStart(6, "0")}` === normalized) {
      const byNumber = await this.prisma.device.findUnique({
        where: { barcodeNumber: number },
        select: { id: true },
      });
      if (!byNumber) throw new NotFoundException("Device not found");
      return byNumber;
    }
    if (normalized.startsWith("DEV-")) {
      throw new BadRequestException("Invalid device barcode");
    }
    if (!/^[A-Z0-9]{2,10}-[0-9]{6,10}$/.test(normalized)) {
      throw new BadRequestException("Invalid device barcode");
    }
    const asset = await this.prisma.trackedAsset.findUnique({
      where: { assetCode: normalized },
      select: { id: true },
    });
    if (!asset) throw new NotFoundException("Device not found");
    const byAsset = await this.prisma.device.findFirst({
      where: { linkedAssetId: asset.id },
      select: { id: true },
    });
    if (!byAsset) throw new NotFoundException("Device not found");
    return byAsset;
  }

  async getDeviceDetail(id: string) {
    const device = await this.prisma.device.findUnique({
      where: { id },
      include: {
        cpu: true,
        motherboard: true,
        ramModules: true,
        disks: true,
        software: true,
        owner: { select: { id: true, username: true, fullName: true } },
        linkedAsset: { select: { id: true, assetCode: true } },
        gitConfig: true,
        components: { orderBy: [{ category: "asc" }, { name: "asc" }] },
        componentHistory: { orderBy: { changedAt: "desc" } },
      },
    });
    if (!device?.owner) return device;
    const cpanelAccount = await this.prisma.cpanelAccount.findUnique({
      where: { username: device.owner.username },
      select: { displayName: true },
    });
    return {
      ...device,
      owner: {
        ...device.owner,
        displayName: cpanelAccount?.displayName ?? null,
      },
    };
  }
}
