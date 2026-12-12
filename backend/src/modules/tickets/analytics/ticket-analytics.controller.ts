import { Controller, Get, Header, Query, UseGuards } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { UserRole } from "@prisma/client";
import { Roles } from "../../auth/roles.decorator";
import { RolesGuard } from "../../auth/roles.guard";
import { TicketAnalyticsSummaryDto, TicketAnalyticsTableDto } from "./ticket-analytics.dto";
import { TicketAnalyticsService } from "./ticket-analytics.service";

@ApiTags("ticket-analytics")
@UseGuards(RolesGuard)
@Roles(UserRole.MANAGER, UserRole.SUPER_ADMIN)
@Controller("tickets/analytics")
export class TicketAnalyticsController {
  constructor(private readonly analytics: TicketAnalyticsService) {}

  @Get("summary") summary(@Query() query: TicketAnalyticsSummaryDto) { return this.analytics.summary(query); }

  @Get("table") table(@Query() query: TicketAnalyticsTableDto) { return this.analytics.table(query); }

  @Get("export")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="tickets-analytics.csv"')
  export(@Query() query: TicketAnalyticsTableDto) { return this.analytics.exportCsv(query); }
}
