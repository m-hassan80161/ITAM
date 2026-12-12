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
  UseGuards,
} from "@nestjs/common";
import { Request } from "express";
import { ApiTags } from "@nestjs/swagger";
import { UserRole } from "@prisma/client";
import { InventoryService } from "./inventory.service";
import { DeviceComponentDto } from "./dto/device-component.dto";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { BranchPatternDto } from "./dto/branch-pattern.dto";
import { CreateBranchDto } from "./dto/create-branch.dto";
import { UpdateBranchDto } from "./dto/update-branch.dto";
import { AssignDeviceOwnerDto } from "./dto/assign-device-owner.dto";
import { AssignDeviceEmailDto } from "./dto/assign-device-email.dto";

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@ApiTags("inventory")
@UseGuards(RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
@Controller("inventory")
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get("mine")
  @Roles(UserRole.EMPLOYEE)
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

  @Get("owners")
  listAssignableDeviceOwners(
    @Req() request: AuthenticatedRequest,
    @Query("search") search?: string,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.inventoryService.listAssignableDeviceOwners(request.user, search);
  }

  @Get("assignment-emails")
  searchAssignmentEmails(@Query("search") search?: string) {
    return this.inventoryService.searchAssignmentEmails(search);
  }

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

  @Put(":id/assignment-email")
  assignEmail(
    @Param("id") id: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto: AssignDeviceEmailDto,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.inventoryService.assignDeviceEmail(request.user, id, dto.assignedEmail);
  }

  @Get()
  list(
    @Req() request: AuthenticatedRequest,
    @Query("skip") skip?: string,
    @Query("take") take?: string,
    @Query("softwareName") softwareName?: string,
    @Query("computerName") computerName?: string,
    @Query("branch") branch?: string,
  ) {
    return this.inventoryService.listDevices({
      skip: skip ? Number(skip) : undefined,
      take: take ? Number(take) : undefined,
      softwareName,
      computerName,
      branch,
      role: request.user?.role,
      actorBranch: request.user?.branch,
    });
  }

  @Get("export")
  exportDevices(
    @Req() request: AuthenticatedRequest,
    @Query("branch") branch?: string,
    @Query("softwareName") softwareName?: string,
    @Query("computerName") computerName?: string,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.inventoryService.exportDevices(
      branch,
      request.user.role,
      request.user.branch,
      softwareName,
      computerName,
    );
  }

  @Get("branch-patterns")
  @Roles(UserRole.SUPER_ADMIN)
  listBranchPatterns() {
    return this.inventoryService.listBranchPatterns();
  }

  @Get("branches")
  @Roles(UserRole.SUPER_ADMIN)
  listBranches(@Query("includeInactive") includeInactive?: string) {
    return this.inventoryService.listBranches(includeInactive === "true");
  }

  @Post("branches")
  @Roles(UserRole.SUPER_ADMIN)
  createBranch(@Body() dto: CreateBranchDto) {
    return this.inventoryService.createBranch(dto.name);
  }

  @Patch("branches/:name")
  @Roles(UserRole.SUPER_ADMIN)
  updateBranch(@Param("name") name: string, @Body() dto: UpdateBranchDto) {
    return this.inventoryService.updateBranch(name, dto);
  }

  @Delete("branches/:name")
  @Roles(UserRole.SUPER_ADMIN)
  deleteBranch(@Param("name") name: string) {
    return this.inventoryService.deleteBranch(name);
  }

  @Post("branch-patterns")
  @Roles(UserRole.SUPER_ADMIN)
  createBranchPattern(
    @Req() request: AuthenticatedRequest,
    @Body() dto: BranchPatternDto,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.inventoryService.createBranchPattern(request.user.id, dto);
  }

  @Delete("branch-patterns/:id")
  @Roles(UserRole.SUPER_ADMIN)
  deleteBranchPattern(@Param("id") id: string) {
    return this.inventoryService.deleteBranchPattern(id);
  }

  @Delete(":id")
  remove(@Param("id") id: string) {
    return this.inventoryService.deleteDevice(id);
  }

  @Get(":id/movements")
  movements(
    @Param("id") id: string,
    @Query("cursor") cursor?: string,
    @Query("take") take?: string,
  ) {
    return this.inventoryService.listDeviceMovements(id, cursor, take);
  }

  @Get("barcode/:code")
  resolveBarcode(@Param("code") code: string) {
    return this.inventoryService.resolveDeviceBarcode(code);
  }

  @Get(":id")
  detail(@Param("id") id: string) {
    return this.inventoryService.getDeviceDetail(id);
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
