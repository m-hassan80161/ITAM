import { Controller, Get, Header, Query, Req, UnauthorizedException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Request } from "express";
import { AuthenticatedUser } from "../../auth/authenticated-user";
import { TicketAnalyticsSummaryDto, TicketAnalyticsTableDto } from "./ticket-analytics.dto";
import { TicketAnalyticsService } from "./ticket-analytics.service";
import { Permissions } from "../../permissions/permissions.decorator";

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@ApiTags("ticket-analytics")
@Controller("tickets/analytics")
export class TicketAnalyticsController {
  constructor(private readonly analytics: TicketAnalyticsService) {}

  @Permissions("reports.view", "tickets.analytics.view", "reports.tickets.view")
  @Get("summary")
  summary(@Req() request: AuthenticatedRequest, @Query() query: TicketAnalyticsSummaryDto) {
    return this.analytics.summary(query, this.requireUser(request));
  }

  @Permissions("reports.view", "tickets.analytics.view", "reports.tickets.view")
  @Get("table")
  table(@Req() request: AuthenticatedRequest, @Query() query: TicketAnalyticsTableDto) {
    return this.analytics.table(query, this.requireUser(request));
  }

  @Permissions("reports.view", "reports.tickets.view", "tickets.analytics.export", "tickets.export")
  @Get("export")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="tickets-analytics.csv"')
  export(@Req() request: AuthenticatedRequest, @Query() query: TicketAnalyticsTableDto) {
    return this.analytics.exportCsv(query, this.requireUser(request));
  }

  private requireUser(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return request.user;
  }
}
