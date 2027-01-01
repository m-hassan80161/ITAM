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
import { AuthenticatedUser } from "../auth/authenticated-user";
import { SetAgentConfigurationPasswordDto } from "./dto/set-agent-configuration-password.dto";
import { AgentReleaseQueryDto } from "./dto/agent-release-query.dto";
import {
  IdentityCandidateQueryDto,
  IdentityHistoryQueryDto,
  PendingIdentityQueryDto,
  ResolveDeviceIdentityDto,
} from "./dto/identity-resolution.dto";
import {
  AgentCredentialActionDto,
  AgentServerUrlDto,
  AgentUpdatePauseDto,
} from "./dto/agent-credential-lifecycle.dto";
import { AgentEnrollmentPolicyDto } from "./dto/agent-enrollment-policy.dto";
import { WindowsAgentService } from "./windows-agent.service";
import { Permissions } from "../permissions/permissions.decorator";

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@ApiTags("windows-agent-management")
@Controller("agent-management")
export class WindowsAgentManagementController {
  constructor(
    private readonly windowsAgentService: WindowsAgentService,
  ) {}

  @Permissions("agents.view")
  @Get()
  list() {
    return this.windowsAgentService.listAgents();
  }

  @Permissions("reports.view", "reports.inventory.view", "agents.analytics.view")
  @Get("analytics")
  analytics() {
    return this.windowsAgentService.analytics();
  }

  @Permissions("agents.manage", "inventory.manage_scans")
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

  @Permissions("agents.config_password.manage")
  @Get("configuration-password/status")
  configurationPasswordStatus() {
    return this.windowsAgentService.configurationPasswordStatus();
  }

  @Permissions("agents.config_password.manage")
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

  @Permissions("agents.releases.manage")
  @Get("releases/latest")
  latestRelease() {
    return this.windowsAgentService.latestRelease();
  }

  @Permissions("agents.releases.manage")
  @Get("releases")
  releases(@Query() query: AgentReleaseQueryDto) {
    return this.windowsAgentService.listReleases(query.skip, query.take);
  }

  @Permissions("agents.releases.manage")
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

  @Permissions("agents.releases.manage")
  @Post("releases/:version/targets/:agentId/start")
  startTargetedUpdate(
    @Param("version") version: string,
    @Param("agentId") agentId: string,
  ) {
    return this.windowsAgentService.startTargetedUpdate(version, agentId);
  }

  @Permissions("agents.identity.resolve")
  @Get("identity-resolution/pending")
  listPendingIdentities(@Query() query: PendingIdentityQueryDto) {
    return this.windowsAgentService.listPendingIdentities(query);
  }

  @Permissions("agents.identity.resolve")
  @Get("identity-resolution/candidates")
  searchIdentityCandidates(@Query() query: IdentityCandidateQueryDto) {
    return this.windowsAgentService.searchIdentityCandidates(query);
  }

  @Permissions("agents.identity.resolve")
  @Get("identity-resolution/history")
  identityResolutionHistory(@Query() query: IdentityHistoryQueryDto) {
    return this.windowsAgentService.listIdentityResolutionHistory(query);
  }

  @Permissions("agents.identity.resolve")
  @Post("identity-resolution/:agentId/resolve")
  resolveDeviceIdentity(
    @Param("agentId") agentId: string,
    @Body() dto: ResolveDeviceIdentityDto,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.windowsAgentService.resolvePendingIdentity(request.user, agentId, dto);
  }

  @Permissions("agents.manage")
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

  @Permissions("agents.manage")
  @Post(":id/delete")
  deleteAgent(@Param("id") id: string, @Body("password") password: unknown) {
    if (typeof password !== "string") {
      throw new BadRequestException("password is required");
    }
    return this.windowsAgentService.deleteAgent(id, password);
  }

  @Permissions("agents.manage")
  @Post(":id/credential/rotation")
  requestCredentialRotation(
    @Param("id") id: string,
    @Body() dto: AgentCredentialActionDto,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.windowsAgentService.requestCredentialRotation(
      request.user,
      id,
      dto.password,
      dto.reason,
    );
  }

  @Permissions("agents.manage")
  @Post(":id/credential/revoke")
  revokeCredential(
    @Param("id") id: string,
    @Body() dto: AgentCredentialActionDto,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.windowsAgentService.revokeAgentCredential(
      request.user,
      id,
      dto.password,
      dto.reason,
    );
  }

  @Permissions("agents.manage")
  @Post(":id/update-check")
  requestUpdateCheck(
    @Param("id") id: string,
    @Body() dto: AgentCredentialActionDto,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.windowsAgentService.requestUpdateCheck(request.user, id, dto.password);
  }

  @Permissions("agents.manage")
  @Post(":id/update-paused")
  setUpdatePaused(
    @Param("id") id: string,
    @Body() dto: AgentUpdatePauseDto,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.windowsAgentService.setUpdatePaused(
      request.user,
      id,
      dto.paused,
      dto.password,
    );
  }

  @Permissions("agents.manage")
  @Post(":id/server-url")
  setServerUrl(
    @Param("id") id: string,
    @Body() dto: AgentServerUrlDto,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.windowsAgentService.setAgentServerUrl(
      request.user,
      id,
      dto.serverUrl,
      dto.password,
    );
  }

  /**
   * Automatic-enrollment controls. These replace the removed enrollment-token
   * endpoints: enrollment needs no administrator-issued secret any more, so an
   * administrator only needs a fleet-wide kill switch (plus the existing
   * per-device disable/delete/credential-revoke actions on this controller).
   */
  @Permissions("agents.enrollment.manage")
  @Get("enrollment-policy")
  enrollmentPolicy() {
    return this.windowsAgentService.enrollmentPolicy();
  }

  @Permissions("agents.enrollment.manage")
  @Put("enrollment-policy")
  setEnrollmentPolicy(
    @Body() dto: AgentEnrollmentPolicyDto,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.windowsAgentService.setEnrollmentPolicy(
      request.user,
      dto.automaticEnrollmentEnabled,
    );
  }

  @Permissions("agents.releases.manage")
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
