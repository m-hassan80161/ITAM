import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Put,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Request } from "express";
import { ApiTags } from "@nestjs/swagger";
import { UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { SetAgentConfigurationPasswordDto } from "./dto/set-agent-configuration-password.dto";
import { AgentReleaseQueryDto } from "./dto/agent-release-query.dto";
import { WindowsAgentService } from "./windows-agent.service";

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@ApiTags("windows-agent-management")
@UseGuards(RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
@Controller("agent-management")
export class WindowsAgentManagementController {
  constructor(private readonly windowsAgentService: WindowsAgentService) {}

  @Get()
  list() {
    return this.windowsAgentService.listAgents();
  }

  @Get("analytics")
  analytics() {
    return this.windowsAgentService.analytics();
  }

  @Post("scans")
  requestInventoryScans(@Body() body: { agentIds?: unknown } | undefined) {
    const agentIds = body?.agentIds;
    if (agentIds !== undefined &&
      (!Array.isArray(agentIds) || agentIds.some((id) => typeof id !== "string"))) {
      throw new BadRequestException("agentIds must be an array of strings");
    }
    return this.windowsAgentService.requestInventoryScans(
      agentIds === undefined ? undefined : agentIds,
    );
  }

  @Get("configuration-password/status")
  configurationPasswordStatus() {
    return this.windowsAgentService.configurationPasswordStatus();
  }

  @Put("configuration-password")
  setConfigurationPassword(
    @Body() dto: SetAgentConfigurationPasswordDto,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.windowsAgentService.setConfigurationPassword(
      dto.password,
      dto.confirmation,
      request.user.id,
    );
  }

  @Get("releases/latest")
  latestRelease() {
    return this.windowsAgentService.latestRelease();
  }

  @Get("releases")
  releases(@Query() query: AgentReleaseQueryDto) {
    return this.windowsAgentService.listReleases(query.skip, query.take);
  }

  @Delete("releases/:version")
  deleteRelease(
    @Param("version") version: string,
    @Body("password") password: unknown,
  ) {
    if (typeof password !== "string") {
      throw new BadRequestException("password is required");
    }
    return this.windowsAgentService.deleteRelease(version, password);
  }

  @Post("releases/:version/targets/:agentId/start")
  startTargetedUpdate(
    @Param("version") version: string,
    @Param("agentId") agentId: string,
  ) {
    return this.windowsAgentService.startTargetedUpdate(version, agentId);
  }

  @Patch(":id/enabled")
  setEnabled(
    @Param("id") id: string,
    @Body() body: { isEnabled?: unknown; password?: unknown } | undefined,
  ) {
    if (!body || typeof body.isEnabled !== "boolean" || typeof body.password !== "string") {
      throw new BadRequestException("isEnabled and password are required");
    }
    return this.windowsAgentService.setAgentEnabled(id, body.isEnabled, body.password);
  }

  @Post(":id/delete")
  deleteAgent(@Param("id") id: string, @Body("password") password: unknown) {
    if (typeof password !== "string") {
      throw new BadRequestException("password is required");
    }
    return this.windowsAgentService.deleteAgent(id, password);
  }

  @Post("releases")
  @UseInterceptors(FileInterceptor("package", {
    limits: { fileSize: 200 * 1024 * 1024, files: 1 },
    fileFilter: (_request, file, callback) => {
      if (!file.originalname.toLowerCase().endsWith(".msi")) {
        callback(new BadRequestException("Only MSI packages are accepted"), false);
        return;
      }
      callback(null, true);
    },
  }))
  publishRelease(
    @Req() request: AuthenticatedRequest,
    @Body("version") version: string,
    @Body("notes") notes: string | undefined,
    @Body("signature") signature: string,
    @Body("password") password: string,
    @Body("targetAll") targetAllValue: unknown,
    @Body("targetAgentIds") targetAgentIdsValue: unknown,
    @UploadedFile() file?: { originalname: string; size: number; buffer: Buffer },
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    if (!file) throw new BadRequestException("An MSI package is required");
    const targetAll = targetAllValue === "true" || targetAllValue === true
      ? true
      : targetAllValue === "false" || targetAllValue === false
        ? false
        : undefined;
    if (targetAll === undefined) throw new BadRequestException("targetAll must be true or false");
    let targetAgentIds: string[];
    try {
      const parsed = typeof targetAgentIdsValue === "string"
        ? JSON.parse(targetAgentIdsValue)
        : targetAgentIdsValue;
      if (!Array.isArray(parsed) || parsed.some((id) => typeof id !== "string")) {
        throw new Error("Invalid target IDs");
      }
      targetAgentIds = parsed;
    } catch {
      throw new BadRequestException("targetAgentIds must be a JSON array of Agent IDs");
    }
    return this.windowsAgentService.publishRelease(
      file,
      version,
      notes,
      signature,
      request.user.fullName,
      password,
      targetAll,
      targetAgentIds,
    );
  }
}
