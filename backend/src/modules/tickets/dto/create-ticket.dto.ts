import { RemoteSupportType, TicketCategory, TicketPriority } from "@prisma/client";
import { ArrayUnique, IsArray, IsDateString, IsEmail, IsEnum, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength, ValidateIf } from "class-validator";

export type ReportedVia = "Phone" | "Walk-in" | "Other";

export class CreateTicketDto {
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  title: string;

  @IsString()
  @MinLength(5)
  @MaxLength(10000)
  description: string;

  @IsEnum(TicketCategory)
  category: TicketCategory;

  @IsOptional()
  @IsEnum(TicketPriority)
  priority?: TicketPriority;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  branch?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  departmentId?: string;

  @IsOptional()
  @IsUUID()
  requesterId?: string;

  // An explicit empty string clears an affected employee's saved email.
  @ValidateIf((dto: CreateTicketDto) => dto.requesterEmail !== undefined && dto.requesterEmail !== "")
  @IsEmail()
  @MaxLength(254)
  requesterEmail?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  requesterName?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  requesterLocation?: string;

  @IsOptional()
  @IsDateString()
  createdAt?: string;

  // An explicit empty string clears an affected employee's saved phone number.
  @ValidateIf((dto: CreateTicketDto) => dto.requesterPhone !== undefined && dto.requesterPhone !== "")
  @IsString()
  @Matches(/^[+0-9().\-\s]{1,32}$/)
  @MaxLength(32)
  requesterPhone?: string;

  @IsOptional()
  @IsEnum(RemoteSupportType)
  remoteSupportType?: RemoteSupportType;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  remoteSupportId?: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsEnum(RemoteSupportType, { each: true })
  remoteSupportMethods?: RemoteSupportType[];

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  vncId?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  anydeskId?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  affectedEmployeeId?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  reportedBy?: string;

  @IsOptional()
  @IsIn(["Phone", "Walk-in", "Other"])
  reportedVia?: ReportedVia;
}
