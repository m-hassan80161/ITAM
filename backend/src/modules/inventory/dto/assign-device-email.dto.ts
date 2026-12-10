import { IsEmail, IsString, MaxLength } from "class-validator";

export class AssignDeviceEmailDto {
  @IsString()
  @IsEmail()
  @MaxLength(254)
  assignedEmail: string;
}
