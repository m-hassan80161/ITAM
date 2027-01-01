import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { InventoryModule } from "./modules/inventory/inventory.module";
import { AuthModule } from "./modules/auth/auth.module";
import { PrismaModule } from "./common/prisma/prisma.module";
import { SecurityModule } from "./common/security/security.module";
import { HealthModule } from "./common/health/health.module";
import { TicketsModule } from "./modules/tickets/tickets.module";
import { LogsModule } from "./modules/logs/logs.module";
import { AssetsModule } from "./modules/assets/assets.module";
import { LookupsModule } from "./modules/lookups/lookups.module";
import { WindowsAgentModule } from "./modules/windows-agent/windows-agent.module";
import { PermissionsModule } from "./modules/permissions/permissions.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { SoftwareComplianceModule } from "./modules/software-compliance/software-compliance.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    SecurityModule,
    HealthModule,
    AuthModule,
    InventoryModule,
    TicketsModule,
    AssetsModule,
    WindowsAgentModule,
    PermissionsModule,
    NotificationsModule,
    SoftwareComplianceModule,
    LogsModule,
    LookupsModule,
  ],
})
export class AppModule {}
