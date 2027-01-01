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
  Req,
  Header,
  StreamableFile,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
  UseGuards,
} from "@nestjs/common";
import { FileInterceptor, FilesInterceptor } from "@nestjs/platform-express";
import { Request } from "express";
import { ApiTags } from "@nestjs/swagger";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { AssetsService } from "./assets.service";
import { CreateAssetDto } from "./dto/create-asset.dto";
import { CreateAssetMaintenanceDto } from "./dto/create-asset-maintenance.dto";
import { AssetMaintenanceReportQueryDto } from "./dto/asset-maintenance-report-query.dto";
import { UpdateAssetMaintenanceDto } from "./dto/update-asset-maintenance.dto";
import { UpdateAssetAssignmentDto } from "./dto/update-asset-assignment.dto";
import { RetireAssetDto } from "./dto/retire-asset.dto";
import { CreateAssetTypeOptionDto } from "./dto/create-asset-type-option.dto";
import { UpdateAssetTypeOptionDto } from "./dto/update-asset-type-option.dto";
import { CreateMaintenanceCatalogItemDto } from "./dto/create-maintenance-catalog-item.dto";
import { UpdateMaintenanceCatalogItemDto } from "./dto/update-maintenance-catalog-item.dto";
import { MaintenanceCatalogQueryDto } from "./dto/maintenance-catalog-query.dto";
import { AssetMaintenanceHistoryQueryDto } from "./dto/asset-maintenance-history-query.dto";
import { AssetMaintenanceLogQueryDto } from "./dto/asset-maintenance-log-query.dto";
import { AssetMaintenanceLogService } from "./asset-maintenance-log.service";
import { Permissions } from "../permissions/permissions.decorator";

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@ApiTags("assets")
@Controller("assets")
export class AssetsController {
  constructor(
    private readonly assetsService: AssetsService,
    private readonly maintenanceLog: AssetMaintenanceLogService,
  ) {}

  @Permissions("assets.view")
  @Get()
  list(@Query("search") search?: string) {
    return this.assetsService.list(search);
  }

  @Permissions("maintenance.view")
  @Get("maintenance")
  maintenanceTimeline(@Query("search") search?: string) {
    return this.assetsService.maintenanceTimeline(search);
  }

  @Permissions("maintenance.view")
  @Get("maintenance-log")
  maintenanceLogList(@Query() query: AssetMaintenanceLogQueryDto) {
    return this.maintenanceLog.list(query);
  }

  @Permissions("maintenance.export")
  @Get("maintenance-log/export.csv")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="maintenance-log.csv"')
  exportMaintenanceLog(@Query() query: AssetMaintenanceLogQueryDto) {
    return new StreamableFile(this.maintenanceLog.exportCsv(query));
  }

  @Permissions("maintenance.view")
  @Get("maintenance/report")
  maintenanceReport(@Query() query: AssetMaintenanceReportQueryDto) {
    return this.assetsService.maintenanceReport(query.search, query.skip, query.take);
  }

  @Permissions("maintenance.view")
  @Get("maintenance-items")
  maintenanceCatalog(@Query() query: MaintenanceCatalogQueryDto) {
    return this.assetsService.maintenanceCatalog(query);
  }

  @Permissions("maintenance.manage_catalog")
  @Post("maintenance-items")
  createMaintenanceCatalogItem(@Body() dto: CreateMaintenanceCatalogItemDto) {
    return this.assetsService.createMaintenanceCatalogItem(dto);
  }

  @Permissions("maintenance.manage_catalog")
  @Patch("maintenance-items/:itemId")
  updateMaintenanceCatalogItem(
    @Param("itemId") itemId: string,
    @Body() dto: UpdateMaintenanceCatalogItemDto,
  ) {
    return this.assetsService.updateMaintenanceCatalogItem(itemId, dto);
  }

  @Permissions("assets.view")
  @Get("report")
  report() {
    return this.assetsService.report();
  }

  @Permissions("assets.view")
  @Get("options")
  options() {
    return this.assetsService.options();
  }

  @Permissions("assets.view")
  @Get("types")
  assetTypes() {
    return this.assetsService.assetTypes();
  }

  @Permissions("assets.manage_types")
  @Post("types")
  createAssetType(@Body() dto: CreateAssetTypeOptionDto) {
    return this.assetsService.createAssetType(dto);
  }

  @Permissions("assets.manage_types")
  @Patch("types/:id")
  updateAssetType(@Param("id") id: string, @Body() dto: UpdateAssetTypeOptionDto) {
    return this.assetsService.updateAssetType(id, dto);
  }

  @Permissions("assets.manage_types")
  @Delete("types/:id")
  deleteAssetType(@Param("id") id: string) {
    return this.assetsService.deleteAssetType(id);
  }

  @Permissions("assets.view")
  @Get("branches")
  branches(@Query("includeInactive") includeInactive?: string) {
    return this.assetsService.branches(includeInactive === "true");
  }

  @Permissions("assets.create")
  @Post()
  create(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateAssetDto,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.assetsService.create(request.user, dto);
  }

  @Permissions("maintenance.costs.view")
  @Get(":id/maintenance-costs")
  maintenanceCostHistory(
    @Param("id") id: string,
    @Query() query: AssetMaintenanceHistoryQueryDto,
  ) {
    return this.assetsService.maintenanceCostHistory(id, query);
  }

  @Permissions("assets.view")
  @Get(":id")
  detail(@Param("id") id: string) {
    return this.assetsService.detail(id);
  }

  @Permissions("assets.delete")
  @Delete(":id")
  delete(@Param("id") id: string) {
    return this.assetsService.delete(id);
  }

  @Permissions("assets.retire")
  @Post(":id/retire")
  retire(@Req() request: AuthenticatedRequest, @Param("id") id: string, @Body() dto: RetireAssetDto) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.assetsService.retire(id, request.user, dto);
  }

  @Permissions("assets.retire")
  @Post(":id/restore")
  restore(@Param("id") id: string) {
    return this.assetsService.restore(id);
  }

  @Permissions("assets.edit")
  @Patch(":id/location")
  updateLocation(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() dto: UpdateAssetAssignmentDto,
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.assetsService.updateAssignment(id, request.user, dto);
  }

  @Permissions("maintenance.create")
  @Post(":id/maintenance")
  @UseInterceptors(FilesInterceptor("files", 5, {
    limits: { fileSize: 10 * 1024 * 1024, files: 5 },
    fileFilter: (_request, file, callback) => {
      if (!["application/pdf", "image/png", "image/jpeg"].includes(file.mimetype)) {
        callback(new BadRequestException("Only PDF, PNG, and JPEG invoices are accepted"), false);
        return;
      }
      callback(null, true);
    },
  }))
  addMaintenance(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() dto: CreateAssetMaintenanceDto,
    @UploadedFiles()
    files: Array<{ originalname: string; mimetype: string; size: number; buffer: Buffer }> = [],
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    return this.assetsService.addMaintenance(id, request.user, dto, files);
  }

  @Permissions("maintenance.edit")
  @Patch(":id/maintenance/:maintenanceId")
  updateMaintenance(
    @Param("id") id: string,
    @Param("maintenanceId") maintenanceId: string,
    @Body() dto: UpdateAssetMaintenanceDto,
  ) {
    return this.assetsService.updateMaintenance(id, maintenanceId, dto);
  }

  @Permissions("assets.manage_photos")
  @Post(":id/photos")
  @UseInterceptors(FileInterceptor("file", {
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    fileFilter: (_request, file, callback) => {
      if (!["image/png", "image/jpeg"].includes(file.mimetype)) {
        callback(new BadRequestException("Only PNG and JPEG photos are accepted"), false);
        return;
      }
      callback(null, true);
    },
  }))
  addPhoto(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body("caption") caption: string | undefined,
    @UploadedFile()
    file?: { originalname: string; mimetype: string; size: number; buffer: Buffer },
  ) {
    if (!request.user) throw new BadRequestException("Authentication required");
    if (!file) throw new BadRequestException("A photo file is required");
    return this.assetsService.addPhoto(id, request.user, file, caption);
  }

  @Permissions("assets.view")
  @Get(":id/photos/:photoId")
  photo(@Param("id") id: string, @Param("photoId") photoId: string) {
    return this.assetsService.photo(id, photoId);
  }

  @Permissions("maintenance.view")
  @Get(":id/maintenance/:maintenanceId/invoices/:invoiceId")
  invoice(
    @Param("id") id: string,
    @Param("maintenanceId") maintenanceId: string,
    @Param("invoiceId") invoiceId: string,
  ) {
    return this.assetsService.invoice(id, maintenanceId, invoiceId);
  }
}
