import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import { Request } from "express";
import { ApiTags } from "@nestjs/swagger";
import { UserRole } from "@prisma/client";
import { InventoryService } from "./inventory.service";
import { DeviceComponentDto } from "./dto/device-component.dto";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { BranchPatternDto } from "./dto/branch-pattern.dto";
import { CreateBranchDto } from "./dto/create-branch.dto";
import { UpdateBranchDto } from "./dto/update-branch.dto";
import { AssignDeviceOwnerDto } from "./dto/assign-device-owner.dto";
import { AssignDeviceEmailDto } from "./dto/assign-device-email.dto";
import { Permissions } from "../permissions/permissions.decorator";

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@ApiTags("inventory")
@UseGuards(RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
@Controller("inventory")
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Permissions("inventory.view_own")
  @Get("mine")
  myEquipment(
    @Req() request: AuthenticatedRequest,
    @Query("deviceSkip") deviceSkip?: string,
    @Query("deviceTake") deviceTake?: string,
    @Query("assetSkip") assetSkip?: string,
    @Query("assetTake") assetTake?: string,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.inventoryService.myEquipment(request.user, {
      deviceSkip: deviceSkip ? Number(deviceSkip) : undefined,
      deviceTake: deviceTake ? Number(deviceTake) : undefined,
      assetSkip: assetSkip ? Number(assetSkip) : undefined,
      assetTake: assetTake ? Number(assetTake) : undefined,
    });
  }

  @Permissions("inventory.assign")
  @Get("owners")
  listAssignableDeviceOwners(
    @Req() request: AuthenticatedRequest,
    @Query("search") search?: string,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.inventoryService.listAssignableDeviceOwners(request.user, search);
  }

  @Permissions("inventory.assign")
  @Get("assignment-emails")
  searchAssignmentEmails(@Query("search") search?: string) {
    return this.inventoryService.searchAssignmentEmails(search);
  }

  @Permissions("inventory.assign")
  @Permissions("inventory.edit")
  @Put(":id/owner")
  assignOwner(
    @Param("id") id: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto: AssignDeviceOwnerDto,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.inventoryService.assignDeviceOwner(
      request.user,
      id,
      dto.ownerId ?? null,
      dto.displayName,
    );
  }

  @Permissions("inventory.assign")
  @Put(":id/assignment-email")
  assignEmail(
    @Param("id") id: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto: AssignDeviceEmailDto,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.inventoryService.assignDeviceEmail(request.user, id, dto.assignedEmail);
  }

  @Permissions("inventory.view", "inventory.devices.view")
  @Get()
  list(
    @Req() request: AuthenticatedRequest,
    @Query("skip") skip?: string,
    @Query("take") take?: string,
    @Query("softwareName") softwareName?: string,
    @Query("computerName") computerName?: string,
    @Query("branch") branch?: string,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.inventoryService.listDevices(request.user, {
      skip: skip ? Number(skip) : undefined,
      take: take ? Number(take) : undefined,
      softwareName,
      computerName,
      branch,
    });
  }

  @Permissions("inventory.export", "inventory.view", "inventory.devices.view")
  @Get("export")
  exportDevices(
    @Req() request: AuthenticatedRequest,
    @Query("branch") branch?: string,
    @Query("softwareName") softwareName?: string,
    @Query("computerName") computerName?: string,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.inventoryService.exportDevices(
      request.user,
      branch,
      softwareName,
      computerName,
    );
  }

  /**
   * "Hardware Inventory Report" — a real `.xlsx` workbook (not a renamed CSV)
   * with the seven agreed columns, for every device matching the filters.
   *
   * Registered before `:id` so the static path is matched first. Permissions and
   * the device/branch scope are identical to `GET /inventory/export`; the CSV
   * export and its response shape are unchanged.
   */
  @Permissions("inventory.export", "inventory.view", "inventory.devices.view")
  @Get("export/hardware-inventory.xlsx")
  async exportHardwareInventoryXlsx(
    @Req() request: AuthenticatedRequest,
    @Query("branch") branch?: string,
    @Query("softwareName") softwareName?: string,
    @Query("computerName") computerName?: string,
    @Query("lang") lang?: string,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    const { buffer, fileName } = await this.inventoryService.exportHardwareInventoryXlsx(
      request.user,
      { branch, softwareName, computerName },
      { isEnglish: lang === "en" },
    );
    return new StreamableFile(buffer, {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      disposition: `attachment; filename="${fileName}"`,
      length: buffer.length,
    });
  }

  @Permissions("branch_patterns.manage")
  @Get("branch-patterns")
  listBranchPatterns() {
    return this.inventoryService.listBranchPatterns();
  }

  @Permissions("branches.manage")
  @Get("branches")
  listBranches(@Query("includeInactive") includeInactive?: string) {
    return this.inventoryService.listBranches(includeInactive === "true");
  }

  @Permissions("branches.manage")
  @Post("branches")
  createBranch(@Body() dto: CreateBranchDto) {
    return this.inventoryService.createBranch(dto.name);
  }

  @Permissions("branches.manage")
  @Patch("branches/:name")
  updateBranch(@Param("name") name: string, @Body() dto: UpdateBranchDto) {
    return this.inventoryService.updateBranch(name, dto);
  }

  @Permissions("branches.manage")
  @Delete("branches/:name")
  deleteBranch(@Param("name") name: string) {
    return this.inventoryService.deleteBranch(name);
  }

  @Permissions("branch_patterns.manage")
  @Post("branch-patterns")
  createBranchPattern(
    @Req() request: AuthenticatedRequest,
    @Body() dto: BranchPatternDto,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.inventoryService.createBranchPattern(request.user.id, dto);
  }

  @Permissions("branch_patterns.manage")
  @Delete("branch-patterns/:id")
  deleteBranchPattern(@Param("id") id: string) {
    return this.inventoryService.deleteBranchPattern(id);
  }

  @Permissions("inventory.delete")
  @Delete(":id")
  remove(@Param("id") id: string) {
    return this.inventoryService.deleteDevice(id);
  }

  @Permissions("inventory.view", "inventory.devices.view")
  @Get(":id/movements")
  movements(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Query("cursor") cursor?: string,
    @Query("take") take?: string,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.inventoryService.listDeviceMovements(request.user, id, cursor, take);
  }

  @Permissions("inventory.view", "inventory.devices.view")
  @Get("barcode/:code")
  resolveBarcode(@Req() request: AuthenticatedRequest, @Param("code") code: string) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.inventoryService.resolveDeviceBarcode(request.user, code);
  }

  @Permissions("inventory.view", "inventory.devices.view")
  @Get(":id")
  detail(@Req() request: AuthenticatedRequest, @Param("id") id: string) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.inventoryService.getDeviceDetail(request.user, id);
  }

  @Permissions("inventory.manage_components")
  @Post(":id/components")
  addComponent(
    @Param("id") id: string,
    @Body() dto: DeviceComponentDto,
  ) {
    return this.inventoryService.addDeviceComponent(id, dto);
  }

  @Permissions("inventory.manage_components")
  @Put(":id/components/:componentId")
  updateComponent(
    @Param("id") id: string,
    @Param("componentId") componentId: string,
    @Body() dto: DeviceComponentDto,
  ) {
    return this.inventoryService.updateDeviceComponent(id, componentId, dto);
  }

  @Permissions("inventory.manage_components")
  @Delete(":id/components/:componentId")
  removeComponent(
    @Param("id") id: string,
    @Param("componentId") componentId: string,
  ) {
    return this.inventoryService.removeDeviceComponent(id, componentId);
  }

  @Post(":id/components")
  addComponent(
    @Param("id") id: string,
    @Body() dto: DeviceComponentDto,
  ) {
    return this.inventoryService.addDeviceComponent(id, dto);
  }

  @Put(":id/components/:componentId")
  updateComponent(
    @Param("id") id: string,
    @Param("componentId") componentId: string,
    @Body() dto: DeviceComponentDto,
  ) {
    return this.inventoryService.updateDeviceComponent(id, componentId, dto);
  }

  @Delete(":id/components/:componentId")
  removeComponent(
    @Param("id") id: string,
    @Param("componentId") componentId: string,
  ) {
    return this.inventoryService.removeDeviceComponent(id, componentId);
  }
}
