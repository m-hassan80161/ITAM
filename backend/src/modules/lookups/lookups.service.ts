import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { LookupKind, Prisma } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";

@Injectable()
export class LookupsService {
  constructor(private readonly prisma: PrismaService) {}

  list(kind?: LookupKind, includeInactive = false) {
    return this.prisma.lookupOption.findMany({
      where: {
        ...(kind ? { kind } : {}),
        ...(!includeInactive ? { isActive: true } : {}),
      },
      orderBy: [{ kind: "asc" }, { name: "asc" }],
      take: 500,
      select: { id: true, kind: true, name: true, isActive: true, updatedAt: true },
    });
  }

  async create(kind: LookupKind, rawName: string) {
    const name = this.normalizeName(rawName);
    const normalizedName = this.nameKey(name);
    if (name.length < 2) throw new BadRequestException("Name must be at least two characters");
    try {
      return await this.prisma.lookupOption.create({
        data: { kind, name, normalizedName },
        select: { id: true, kind: true, name: true, isActive: true, updatedAt: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const existing = await this.prisma.lookupOption.findUnique({
          where: { kind_normalizedName: { kind, normalizedName } },
          select: { id: true, isActive: true },
        });
        if (existing && !existing.isActive) {
          return this.prisma.lookupOption.update({
            where: { id: existing.id },
            data: { name, isActive: true },
            select: { id: true, kind: true, name: true, isActive: true, updatedAt: true },
          });
        }
        throw new BadRequestException("This option already exists");
      }
      throw error;
    }
  }

  async update(id: string, input: { name?: string; isActive?: boolean }) {
    const current = await this.prisma.lookupOption.findUnique({
      where: { id },
      select: { id: true, kind: true, name: true, isActive: true },
    });
    if (!current) throw new NotFoundException("Option not found");
    const name = input.name === undefined ? current.name : this.normalizeName(input.name);
    if (name.length < 2) throw new BadRequestException("Name must be at least two characters");
    try {
      return await this.prisma.lookupOption.update({
        where: { id },
        data: {
          ...(input.name !== undefined
            ? { name, normalizedName: this.nameKey(name) }
            : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
        select: { id: true, kind: true, name: true, isActive: true, updatedAt: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new BadRequestException("This option already exists");
      }
      throw error;
    }
  }

  async remove(id: string) {
    try {
      await this.prisma.lookupOption.update({
        where: { id },
        data: { isActive: false },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        throw new NotFoundException("Option not found");
      }
      throw error;
    }
    return { id, isActive: false };
  }

  private normalizeName(value: string) {
    return value.trim().replace(/\s+/g, " ");
  }

  private nameKey(value: string) {
    return this.normalizeName(value).toLocaleLowerCase("en-US");
  }
}
