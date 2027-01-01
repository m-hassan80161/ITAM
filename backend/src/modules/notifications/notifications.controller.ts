import {
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Request } from "express";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { NotificationQueryDto } from "./dto/notification-query.dto";
import { NotificationsService } from "./notifications.service";

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

/** Every authenticated user may read only their own notifications. */
@ApiTags("notifications")
@Controller("notifications")
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  list(@Req() request: AuthenticatedRequest, @Query() query: NotificationQueryDto) {
    return this.notificationsService.list(this.requireUser(request), query);
  }

  @Post("read-all")
  markAllRead(@Req() request: AuthenticatedRequest) {
    return this.notificationsService.markAllRead(this.requireUser(request));
  }

  @Post(":id/read")
  markRead(@Req() request: AuthenticatedRequest, @Param("id") id: string) {
    return this.notificationsService.markRead(this.requireUser(request), id);
  }

  private requireUser(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return request.user;
  }
}
