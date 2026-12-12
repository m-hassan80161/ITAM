import { Type } from "class-transformer";
import { IsDateString, IsEnum, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { TicketCategory, TicketPriority, TicketStatus } from "@prisma/client";

export class TicketAnalyticsSummaryDto {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsEnum(TicketStatus) status?: TicketStatus;
  @IsOptional() @IsEnum(TicketPriority) priority?: TicketPriority;
  @IsOptional() @IsEnum(TicketCategory) category?: TicketCategory;
  @IsOptional() @IsString() @MaxLength(120) branch?: string;
  @IsOptional() @IsString() @MaxLength(80) assignedAdminId?: string;
  @IsOptional() @IsIn(["day", "week", "month"]) trendGroup?: "day" | "week" | "month";
}

export enum TicketTableSortField {
  TICKET_NUMBER = "ticketNumber",
  CREATED_AT = "createdAt",
  PRIORITY = "priority",
  STATUS = "status",
}

export class TicketAnalyticsTableDto extends TicketAnalyticsSummaryDto {
  @IsOptional() @IsString() @MaxLength(120) search?: string;
  @IsOptional() @IsEnum(TicketTableSortField) sortBy: TicketTableSortField = TicketTableSortField.CREATED_AT;
  @IsOptional() @IsIn(["asc", "desc"]) sortOrder: "asc" | "desc" = "desc";
  @Type(() => Number) @IsOptional() @IsInt() @Min(1) @Max(100) page: number = 1;
  @Type(() => Number) @IsOptional() @IsInt() @Min(10) @Max(100) pageSize: number = 25;
}
