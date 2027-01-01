import { Body, Controller, Get, Param, Patch, UseGuards } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { SlaService } from "./sla.service";
import { UpdateSlaTargetsDto } from "./sla.dto";
import { Permissions } from "../../permissions/permissions.decorator";

@ApiTags("sla")
@Controller("tickets/sla")
export class SlaController {
  constructor(private readonly sla: SlaService) {}

  @Permissions("tickets.sla.manage")
  @Get("policies")
  policies() {
    return this.sla.listPolicies();
  }

  @Permissions("tickets.sla.manage")
  @Patch("policies/:id/targets")
  updateTargets(@Param("id") id: string, @Body() dto: UpdateSlaTargetsDto) {
    return this.sla.updateTargets(id, dto);
  }
}
