import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  StreamableFile,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Request } from "express";
import type { AuthenticatedUser } from "../auth/authenticated-user";
import { Permissions } from "../permissions/permissions.decorator";
import { SoftwareComplianceService } from "./software-compliance.service";
import {
  CreateSoftwarePolicyDto,
  CreateSoftwarePolicyExemptionDto,
  SetSoftwarePolicyStatusDto,
  UpdateSoftwarePolicyDto,
} from "./dto/software-policy.dto";
import {
  SoftwareComplianceHistoryQueryDto,
  SoftwareComplianceOverviewQueryDto,
  SoftwareCompliancePolicyDevicesQueryDto,
  SoftwareComplianceReportQueryDto,
} from "./dto/software-compliance-query.dto";

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@ApiTags("software-compliance")
@Controller("software-compliance")
export class SoftwareComplianceController {
  constructor(private readonly softwareCompliance: SoftwareComplianceService) {}

  private actor(request: AuthenticatedRequest): AuthenticatedUser {
    if (!request.user) throw new BadRequestException("Authentication required");
    return request.user;
  }

  @Permissions("software.compliance.view")
  @Get("overview")
  overview(
    @Req() request: AuthenticatedRequest,
    @Query() query: SoftwareComplianceOverviewQueryDto,
  ) {
    return this.softwareCompliance.overview(this.actor(request), query);
  }

  @Permissions("software.compliance.view")
  @Get("policies")
  listPolicies() {
    return this.softwareCompliance.listPolicies();
  }

  @Permissions("software.policies.create")
  @Post("policies")
  createPolicy(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateSoftwarePolicyDto,
  ) {
    return this.softwareCompliance.createPolicy(this.actor(request), dto);
  }

  @Permissions("software.policies.update")
  @Patch("policies/:id")
  updatePolicy(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpdateSoftwarePolicyDto,
  ) {
    return this.softwareCompliance.updatePolicy(this.actor(request), id, dto);
  }

  @Permissions("software.policies.disable")
  @Post("policies/:id/status")
  setPolicyStatus(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto: SetSoftwarePolicyStatusDto,
  ) {
    return this.softwareCompliance.setPolicyStatus(this.actor(request), id, dto.isActive);
  }

  @Permissions("software.compliance.view")
  @Get("policies/:id")
  policyDetail(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.softwareCompliance.policyDetail(this.actor(request), id);
  }

  @Permissions("software.compliance.view")
  @Get("policies/:id/devices")
  policyDevices(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
    @Query() query: SoftwareCompliancePolicyDevicesQueryDto,
  ) {
    return this.softwareCompliance.policyDevices(this.actor(request), id, query);
  }

  @Permissions("software.compliance.view")
  @Get("policies/:id/history")
  policyHistory(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
    @Query() query: SoftwareComplianceHistoryQueryDto,
  ) {
    return this.softwareCompliance.policyHistory(this.actor(request), id, query);
  }

  @Permissions("software.compliance.view")
  @Get("policies/:id/exemptions")
  policyExemptions(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
    @Query() query: SoftwareComplianceHistoryQueryDto,
  ) {
    return this.softwareCompliance.policyExemptions(this.actor(request), id, query);
  }

  @Permissions("software.policies.update")
  @Post("policies/:id/exemptions")
  addExemption(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateSoftwarePolicyExemptionDto,
  ) {
    return this.softwareCompliance.addExemption(this.actor(request), id, dto);
  }

  @Permissions("software.policies.update")
  @Delete("policies/:id/exemptions/:exemptionId")
  removeExemption(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("exemptionId", ParseUUIDPipe) exemptionId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.softwareCompliance.removeExemption(this.actor(request), id, exemptionId);
  }

  @Permissions("software.compliance.view")
  @Get("devices/:deviceId")
  deviceCompliance(
    @Param("deviceId", ParseUUIDPipe) deviceId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.softwareCompliance.deviceCompliance(this.actor(request), deviceId);
  }

  @Permissions("software.compliance.view")
  @Get("report")
  report(
    @Req() request: AuthenticatedRequest,
    @Query() query: SoftwareComplianceReportQueryDto,
  ) {
    return this.softwareCompliance.report(this.actor(request), query);
  }

  @Permissions("software.compliance.view", "software.compliance.export")
  @Get("report/export.csv")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="software-compliance.csv"')
  async exportReport(
    @Req() request: AuthenticatedRequest,
    @Query() query: SoftwareComplianceReportQueryDto,
  ) {
    return new StreamableFile(await this.softwareCompliance.exportReport(this.actor(request), query));
  }
}
