import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards, ParseEnumPipe } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { LookupKind, UserRole } from "@prisma/client";
import { CreateLookupDto } from "./dto/create-lookup.dto";
import { UpdateLookupDto } from "./dto/update-lookup.dto";
import { LookupsService } from "./lookups.service";
import { Permissions } from "../permissions/permissions.decorator";

@ApiTags("lookups")
@Controller("lookups")
export class LookupsController {
  constructor(private readonly lookupsService: LookupsService) {}

  @Permissions("lookups.view")
  @Get()
  list(
    @Query("kind", new ParseEnumPipe(LookupKind, { optional: true })) kind?: LookupKind,
    @Query("includeInactive") includeInactive?: string,
  ) {
    return this.lookupsService.list(kind, includeInactive === "true");
  }

  @Permissions("lookups.manage")
  @Post()
  create(@Body() dto: CreateLookupDto) {
    return this.lookupsService.create(dto.kind, dto.name);
  }

  @Permissions("lookups.manage")
  @Patch(":id")
  update(@Param("id", ParseUUIDPipe) id: string, @Body() dto: UpdateLookupDto) {
    return this.lookupsService.update(id, dto);
  }

  @Permissions("lookups.manage")
  @Delete(":id")
  remove(@Param("id", ParseUUIDPipe) id: string) {
    return this.lookupsService.remove(id);
  }
}
