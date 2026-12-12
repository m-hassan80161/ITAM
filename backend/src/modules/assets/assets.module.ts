import { Module } from "@nestjs/common";
import { AssetsController } from "./assets.controller";
import { AssetAnalyticsController } from "./analytics/asset-analytics.controller";
import { AssetAnalyticsService } from "./analytics/asset-analytics.service";
import { AssetMaintenanceAnalyticsService } from "./analytics/asset-maintenance-analytics.service";
import { AssetsService } from "./assets.service";
import { AssetMaintenanceLogService } from "./asset-maintenance-log.service";

@Module({
  controllers: [AssetAnalyticsController, AssetsController],
  providers: [AssetsService, AssetAnalyticsService, AssetMaintenanceAnalyticsService, AssetMaintenanceLogService],
})
export class AssetsModule {}
