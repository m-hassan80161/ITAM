import { Module } from "@nestjs/common";
import { LogsModule } from "../logs/logs.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { TicketAccessService } from "./ticket-access.service";
import { TicketsController } from "./tickets.controller";
import { TicketsService } from "./tickets.service";
import { SlaController } from "./sla/sla.controller";
import { SlaService } from "./sla/sla.service";
import { TicketAnalyticsController } from "./analytics/ticket-analytics.controller";
import { TicketAnalyticsService } from "./analytics/ticket-analytics.service";
import { TicketResolutionMetricsService } from "./analytics/ticket-resolution-metrics.service";
import { KnowledgeBaseController } from "./knowledge-base.controller";
import { KnowledgeBaseService } from "./knowledge-base.service";

@Module({
  imports: [LogsModule, NotificationsModule],
  controllers: [TicketAnalyticsController, SlaController, TicketsController, KnowledgeBaseController],
  providers: [TicketAccessService, TicketAnalyticsService, TicketResolutionMetricsService, SlaService, TicketsService, KnowledgeBaseService],
  exports: [TicketsService, SlaService],
})
export class TicketsModule {}
