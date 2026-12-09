import { IsString, MaxLength, MinLength } from "class-validator";

export class TicketProgressUpdateDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  content!: string;
}
