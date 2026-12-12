import { Controller, Get, Header, Query, UseGuards } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { UserRole } from "@prisma/client";
import { Roles } from "../../auth/roles.decorator";
import { RolesGuard } from "../../auth/roles.guard";
import { AssetMaintenanceAnalyticsService } from "./asset-maintenance-analytics.service";
import { AssetAnalyticsService } from "./asset-analytics.service";
import { AssetAnalyticsSummaryQueryDto, AssetAnalyticsTableQueryDto } from "./asset-analytics.dto";
import { MaintenanceCostTableQueryDto } from "../dto/maintenance-cost-table-query.dto";

@ApiTags("asset-analytics")
@UseGuards(RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
@Controller("assets/analytics")
export class AssetAnalyticsController {
  constructor(
    private readonly analytics: AssetAnalyticsService,
    private readonly maintenanceAnalytics: AssetMaintenanceAnalyticsService,
  ) {}

  @Get("summary")
  summary(@Query() query: AssetAnalyticsSummaryQueryDto) {
    return this.analytics.summary(query);
  }

  @Get("maintenance")
  maintenance(@Query() query: AssetAnalyticsSummaryQueryDto) {
    return this.maintenanceAnalytics.summary(query);
  }

  @Get("maintenance/items")
  maintenanceItems(@Query() query: MaintenanceCostTableQueryDto) {
    return this.maintenanceAnalytics.items(query);
  }

  @Get("maintenance/assets")
  maintenanceAssets(@Query() query: MaintenanceCostTableQueryDto) {
    return this.maintenanceAnalytics.assets(query);
  }

  @Get("table")
  table(@Query() query: AssetAnalyticsTableQueryDto) {
    return this.analytics.table(query);
  }

  @Get("export")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="assets-analytics.csv"')
  export(@Query() query: AssetAnalyticsTableQueryDto) {
    return this.analytics.exportCsv(query);
  }
}
