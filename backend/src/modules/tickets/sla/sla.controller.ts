import { Body, Controller, Get, Param, Patch, UseGuards } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { UserRole } from "@prisma/client";
import { Roles } from "../../auth/roles.decorator";
import { RolesGuard } from "../../auth/roles.guard";
import { SlaService } from "./sla.service";
import { UpdateSlaTargetsDto } from "./sla.dto";

@ApiTags("sla")
@UseGuards(RolesGuard)
@Roles(UserRole.MANAGER, UserRole.SUPER_ADMIN)
@Controller("tickets/sla")
export class SlaController {
  constructor(private readonly sla: SlaService) {}

  @Get("policies")
  policies() {
    return this.sla.listPolicies();
  }

  @Patch("policies/:id/targets")
  updateTargets(@Param("id") id: string, @Body() dto: UpdateSlaTargetsDto) {
    return this.sla.updateTargets(id, dto);
  }
}
