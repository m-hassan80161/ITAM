import { Global, Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { LogsModule } from "../logs/logs.module";
import { PermissionsController } from "./permissions.controller";
import { PermissionsGuard } from "./permissions.guard";
import { PermissionsService } from "./permissions.service";

@Global()
@Module({
  imports: [LogsModule],
  controllers: [PermissionsController],
  providers: [
    PermissionsService,
    PermissionsGuard,
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
  exports: [PermissionsService, PermissionsGuard],
})
export class PermissionsModule {}
