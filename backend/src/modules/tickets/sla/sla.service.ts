import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { TicketPriority } from "@prisma/client";
import { PrismaService } from "../../../common/prisma/prisma.service";
import { computeDueDates } from "./sla.utils";
import { UpdateSlaTargetsDto } from "./sla.dto";

const CACHE_MS = 60_000;

type CachedPolicy = {
  loadedAt: number;
  policyId: string;
  targets: Map<TicketPriority, { responseMinutes: number; resolutionMinutes: number }>;
};

@Injectable()
export class SlaService {
  private cache?: CachedPolicy;

  constructor(private readonly prisma: PrismaService) {}

  private async defaultPolicy(): Promise<CachedPolicy | null> {
    if (this.cache && Date.now() - this.cache.loadedAt < CACHE_MS) return this.cache;
    const policy = await this.prisma.slaPolicy.findFirst({
      where: { isDefault: true, isActive: true },
      include: { targets: true },
    });
    if (!policy) {
      this.cache = undefined;
      return null;
    }
    this.cache = {
      loadedAt: Date.now(),
      policyId: policy.id,
      targets: new Map(policy.targets.map((t) => [t.priority, t])),
    };
    return this.cache;
  }

  // Returns {} when no active policy exists so ticket creation never fails because of SLA configuration.
  async dueDates(
    priority: TicketPriority,
    anchor: Date,
    waitingMs = 0,
  ): Promise<{ slaPolicyId?: string; responseDueAt?: Date; resolutionDueAt?: Date }> {
    const policy = await this.defaultPolicy();
    const target = policy?.targets.get(priority);
    if (!policy || !target) return {};
    return { slaPolicyId: policy.policyId, ...computeDueDates(anchor, target, waitingMs) };
  }

  listPolicies() {
    return this.prisma.slaPolicy.findMany({
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      include: { targets: { orderBy: { priority: "asc" } } },
    });
  }

  async updateTargets(policyId: string, dto: UpdateSlaTargetsDto) {
    const policy = await this.prisma.slaPolicy.findUnique({ where: { id: policyId }, select: { id: true } });
    if (!policy) throw new NotFoundException("SLA policy not found");
    const seen = new Set<TicketPriority>();
    for (const target of dto.targets) {
      if (seen.has(target.priority)) throw new BadRequestException("Duplicate priority in targets");
      seen.add(target.priority);
      if (target.resolutionMinutes < target.responseMinutes) {
        throw new BadRequestException("Resolution target must not be shorter than the response target");
      }
    }
    await this.prisma.$transaction(
      dto.targets.map((target) =>
        this.prisma.slaPolicyTarget.upsert({
          where: { policyId_priority: { policyId, priority: target.priority } },
          create: { policyId, ...target },
          update: { responseMinutes: target.responseMinutes, resolutionMinutes: target.resolutionMinutes },
        }),
      ),
    );
    this.cache = undefined;
    return this.listPolicies();
  }
}
