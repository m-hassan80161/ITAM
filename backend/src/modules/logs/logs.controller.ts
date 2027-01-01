import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import { Request } from "express";
import { ApiTags } from "@nestjs/swagger";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { LogQueryDto } from "./dto/log-query.dto";
import { LogsService } from "./logs.service";
import { ClientLogDto } from "./dto/client-log.dto";
import { Permissions } from "../permissions/permissions.decorator";

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@ApiTags("logs")
@Controller("logs")
export class LogsController {
  constructor(private readonly logsService: LogsService) {}

  @Permissions("reports.view", "logs.view", "reports.activity.view")
  @Get()
  list(@Req() request: AuthenticatedRequest, @Query() query: LogQueryDto) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return this.logsService.list(request.user, query);
  }

  @Permissions("reports.view", "reports.activity.view", "logs.analytics.view")
  @Get("analytics")
  analytics(@Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return this.logsService.analytics(request.user);
  }

  @Permissions("reports.view", "reports.activity.view", "logs.analytics.view")
  @Get("agent-updates")
  agentUpdates(@Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return this.logsService.agentUpdateOverview(request.user);
  }

  @Post("client")
  async clientEvent(
    @Req() request: AuthenticatedRequest,
    @Body() dto: ClientLogDto,
  ) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    await this.logsService.safeRecord(
      this.logsService.clientEvent(request.user.id, dto),
    );
    return { status: "accepted" };
  }
}
