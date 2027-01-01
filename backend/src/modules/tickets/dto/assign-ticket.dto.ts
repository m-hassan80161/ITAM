import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class AssignTicketDto {
  @IsString()
  @MinLength(1)
  assignedAdminId: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}
