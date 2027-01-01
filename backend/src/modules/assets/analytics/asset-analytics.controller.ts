import { Controller, Get, Header, Query, UseGuards } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { AssetMaintenanceAnalyticsService } from "./asset-maintenance-analytics.service";
import { AssetAnalyticsService } from "./asset-analytics.service";
import { AssetAnalyticsSummaryQueryDto, AssetAnalyticsTableQueryDto } from "./asset-analytics.dto";
import { MaintenanceCostTableQueryDto } from "../dto/maintenance-cost-table-query.dto";
import { Permissions } from "../../permissions/permissions.decorator";

@ApiTags("asset-analytics")
@Controller("assets/analytics")
export class AssetAnalyticsController {
  constructor(
    private readonly analytics: AssetAnalyticsService,
    private readonly maintenanceAnalytics: AssetMaintenanceAnalyticsService,
  ) {}

  @Permissions("reports.view", "assets.analytics.view", "reports.assets.view")
  @Get("summary")
  summary(@Query() query: AssetAnalyticsSummaryQueryDto) {
    return this.analytics.summary(query);
  }

  @Permissions("reports.view", "reports.assets.view", "maintenance.costs.view")
  @Get("maintenance")
  maintenance(@Query() query: AssetAnalyticsSummaryQueryDto) {
    return this.maintenanceAnalytics.summary(query);
  }

  @Permissions("reports.view", "reports.assets.view", "maintenance.costs.view")
  @Get("maintenance/items")
  maintenanceItems(@Query() query: MaintenanceCostTableQueryDto) {
    return this.maintenanceAnalytics.items(query);
  }

  @Permissions("reports.view", "reports.assets.view", "maintenance.costs.view")
  @Get("maintenance/assets")
  maintenanceAssets(@Query() query: MaintenanceCostTableQueryDto) {
    return this.maintenanceAnalytics.assets(query);
  }

  @Permissions("reports.view", "assets.analytics.view", "reports.assets.view")
  @Get("table")
  table(@Query() query: AssetAnalyticsTableQueryDto) {
    return this.analytics.table(query);
  }

  @Permissions("reports.view", "assets.analytics.view", "reports.assets.view", "assets.export")
  @Get("export")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="assets-analytics.csv"')
  export(@Query() query: AssetAnalyticsTableQueryDto) {
    return this.analytics.exportCsv(query);
  }
}
