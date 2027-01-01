import { Injectable, NotFoundException } from "@nestjs/common";
import { NotificationType, Prisma } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { NotificationQueryDto } from "./dto/notification-query.dto";

export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  ticketId?: string | null;
  metadata?: Prisma.InputJsonValue;
}

type DbClient = PrismaService | Prisma.TransactionClient;

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  create(input: CreateNotificationInput, client: DbClient = this.prisma) {
    return client.notification.create({
      data: {
        userId: input.userId,
        type: input.type,
        title: input.title,
        message: input.message,
        ticketId: input.ticketId ?? null,
        metadata: input.metadata,
      },
    });
  }

  async createMany(inputs: CreateNotificationInput[], client: DbClient = this.prisma) {
    const unique = new Map<string, CreateNotificationInput>();
    for (const input of inputs) {
      if (!input.userId) continue;
      unique.set(`${input.userId}:${input.type}:${input.ticketId ?? ""}`, input);
    }
    if (!unique.size) return;
    await client.notification.createMany({
      data: [...unique.values()].map((input) => ({
        userId: input.userId,
        type: input.type,
        title: input.title,
        message: input.message,
        ticketId: input.ticketId ?? null,
        metadata: input.metadata,
      })),
    });
  }

  async list(actor: AuthenticatedUser, query: NotificationQueryDto) {
    const where: Prisma.NotificationWhereInput = {
      userId: actor.id,
      ...(query.unreadOnly ? { isRead: false } : {}),
    };
    const [data, total, unread] = await this.prisma.$transaction([
      this.prisma.notification.findMany({
        where,
        skip: query.skip,
        take: query.take,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId: actor.id, isRead: false } }),
    ]);
    return { data, total, unread, skip: query.skip, take: query.take };
  }

  async markRead(actor: AuthenticatedUser, id: string) {
    const updated = await this.prisma.notification.updateMany({
      where: { id, userId: actor.id },
      data: { isRead: true, readAt: new Date() },
    });
    if (!updated.count) throw new NotFoundException("Notification not found");
    return { id, isRead: true };
  }

  async markAllRead(actor: AuthenticatedUser) {
    const updated = await this.prisma.notification.updateMany({
      where: { userId: actor.id, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { updated: updated.count };
  }
}
