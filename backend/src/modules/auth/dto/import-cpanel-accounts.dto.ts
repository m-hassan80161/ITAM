import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsEmail } from "class-validator";

export class ImportCpanelAccountsDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @IsEmail({}, { each: true })
  emails: string[];
}
