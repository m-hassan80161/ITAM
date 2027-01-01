import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Request, Response } from "express";
import { ApiTags } from "@nestjs/swagger";
import { Public } from "../auth/public.decorator";
import { AuthorizeServerChangeDto } from "./dto/authorize-server-change.dto";
import { AgentHeartbeatDto } from "./dto/agent-heartbeat.dto";
import { AgentUpdateStatusDto } from "./dto/agent-update-status.dto";
import { EnrollAgentDto } from "./dto/enroll-agent.dto";
import { WindowsAgentGuard } from "./windows-agent.guard";
import { WindowsAgentService } from "./windows-agent.service";
import { getClientIp } from "../../common/security/client-ip";

interface AgentRequest extends Request {
  windowsAgentId?: string;
}

@ApiTags("windows-agent")
@Controller("windows-agent")
export class WindowsAgentController {
  constructor(private readonly windowsAgentService: WindowsAgentService) {}

  /**
   * Automatic enrollment (no enrollment token by design). The client IP is only
   * used for rate limiting and auditing — never for identity, which is resolved
   * server-side from hardware identifiers.
   */
  @Public()
  @Post("enroll")
  enroll(@Body() dto: EnrollAgentDto, @Req() request: Request) {
    return this.windowsAgentService.enroll(dto, { ipAddress: getClientIp(request) });
  }

  @Public()
  @Post("configuration/authorize")
  authorizeServerChange(@Body() dto: AuthorizeServerChangeDto) {
    return this.windowsAgentService.authorizeServerChange(dto.installId, dto.password);
  }

  @Public()
  @Post("configuration/authorize-exit")
  authorizeExit(@Body() dto: AuthorizeServerChangeDto) {
    return this.windowsAgentService.authorizeExit(dto.installId, dto.password);
  }

  @Public()
  @UseGuards(WindowsAgentGuard)
  @Post("heartbeat")
  heartbeat(@Req() request: AgentRequest, @Body() dto: AgentHeartbeatDto) {
    if (!request.windowsAgentId) throw new BadRequestException("Agent authentication required");
    return this.windowsAgentService.heartbeat(request.windowsAgentId, dto);
  }

  @Public()
  @UseGuards(WindowsAgentGuard)
  @Post("inventory-scan")
  submitInventoryScan(@Req() request: AgentRequest, @Body() dto: AgentHeartbeatDto) {
    if (!request.windowsAgentId) throw new BadRequestException("Agent authentication required");
    return this.windowsAgentService.submitInventoryScan(request.windowsAgentId, dto);
  }

  @Public()
  @UseGuards(WindowsAgentGuard)
  @Post("inventory-scan/failure")
  reportInventoryScanFailure(
    @Req() request: AgentRequest,
    @Body() body: { message?: unknown },
  ) {
    if (!request.windowsAgentId) throw new BadRequestException("Agent authentication required");
    if (typeof body?.message !== "string" || !body.message.trim()) {
      throw new BadRequestException("Scan failure message is required");
    }
    return this.windowsAgentService.reportInventoryScanFailure(request.windowsAgentId, body.message);
  }

  @Public()
  @UseGuards(WindowsAgentGuard)
  @Post("update-status")
  reportUpdateStatus(@Req() request: AgentRequest, @Body() dto: AgentUpdateStatusDto) {
    if (!request.windowsAgentId) throw new BadRequestException("Agent authentication required");
    return this.windowsAgentService.reportUpdateStatus(request.windowsAgentId, dto);
  }

  /**
   * Rotates this Agent's long-term credential without reinstalling the MSI.
   * The request is authenticated with the Agent's current credential and the new
   * secret is generated on the device; the server stores only its hash.
   */
  @Public()
  @UseGuards(WindowsAgentGuard)
  @Post("credential/rotate")
  rotateCredential(@Req() request: AgentRequest, @Body() body: { newSecret?: unknown }) {
    if (!request.windowsAgentId) throw new BadRequestException("Agent authentication required");
    return this.windowsAgentService.rotateAgentCredential(request.windowsAgentId, body?.newSecret);
  }

  @Public()
  @UseGuards(WindowsAgentGuard)
  @Get("releases/latest")
  latestRelease(@Req() request: AgentRequest) {
    if (!request.windowsAgentId) throw new BadRequestException("Agent authentication required");
    return this.windowsAgentService.latestRelease(request.windowsAgentId);
  }

  /**
   * Lightweight authenticated probe used by the Agent to confirm which credential
   * is currently active after a rotation. Never returns credential material.
   */
  @Public()
  @UseGuards(WindowsAgentGuard)
  @Get("credential/status")
  credentialStatus(@Req() request: AgentRequest) {
    if (!request.windowsAgentId) throw new BadRequestException("Agent authentication required");
    return this.windowsAgentService.credentialStatus(request.windowsAgentId);
  }

  @Public()
  @UseGuards(WindowsAgentGuard)
  @Get("releases/:version/package")
  async releasePackage(
    @Param("version") version: string,
    @Req() request: AgentRequest,
    @Res() response: Response,
  ) {
    if (!request.windowsAgentId) throw new BadRequestException("Agent authentication required");
    const release = await this.windowsAgentService.releasePackage(version, request.windowsAgentId);
    response.setHeader("Content-Type", "application/octet-stream");
    response.setHeader("Content-Disposition", `attachment; filename="ITAM-WindowsAgent-${version}.msi"`);
    response.setHeader("X-Agent-SHA256", release.sha256);
    response.setHeader("X-Agent-Signature", release.signature);
    release.stream.on("error", (error) => response.destroy(error));
    release.stream.pipe(response);
  }
}
