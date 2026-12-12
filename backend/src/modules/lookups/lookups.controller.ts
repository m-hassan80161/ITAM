import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards, ParseEnumPipe } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { LookupKind, UserRole } from "@prisma/client";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { CreateLookupDto } from "./dto/create-lookup.dto";
import { UpdateLookupDto } from "./dto/update-lookup.dto";
import { LookupsService } from "./lookups.service";

@ApiTags("lookups")
@UseGuards(RolesGuard)
@Controller("lookups")
export class LookupsController {
  constructor(private readonly lookupsService: LookupsService) {}

  @Get()
  @Roles(UserRole.EMPLOYEE, UserRole.ADMIN, UserRole.MANAGER, UserRole.SUPER_ADMIN)
  list(
    @Query("kind", new ParseEnumPipe(LookupKind, { optional: true })) kind?: LookupKind,
    @Query("includeInactive") includeInactive?: string,
  ) {
    return this.lookupsService.list(kind, includeInactive === "true");
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  create(@Body() dto: CreateLookupDto) {
    return this.lookupsService.create(dto.kind, dto.name);
  }

  @Patch(":id")
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  update(@Param("id", ParseUUIDPipe) id: string, @Body() dto: UpdateLookupDto) {
    return this.lookupsService.update(id, dto);
  }

  @Delete(":id")
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  remove(@Param("id", ParseUUIDPipe) id: string) {
    return this.lookupsService.remove(id);
  }
}
