import {
  Body,
  BadRequestException,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Request, Response } from "express";
import { ApiTags } from "@nestjs/swagger";
import { AuthService } from "./auth.service";
import { SESSION_COOKIE, SESSION_DURATION_MS } from "./auth.constants";
import { Public } from "./public.decorator";
import { LoginDto } from "./dto/login.dto";
import { UpdateSettingsDto } from "./dto/update-settings.dto";
import { UpdateAdminBranchDto } from "./dto/update-admin-branch.dto";
import { CreateLocalUserDto } from "./dto/create-local-user.dto";
import { CreateEmployeeDto } from "./dto/create-employee.dto";
import { AuthenticatedUser } from "./authenticated-user";
import { UpdateLocalUserDto } from "./dto/update-local-user.dto";
import { DeleteLocalUserDto } from "./dto/delete-local-user.dto";
import { CpanelArchiveService } from "./cpanel-archive.service";
import { RequestRegistrationCodeDto } from "./dto/request-registration-code.dto";
import { CompleteRegistrationDto } from "./dto/complete-registration.dto";
import { CompletePasswordResetDto } from "./dto/complete-password-reset.dto";
import { CreateCpanelAccountDto } from "./dto/create-cpanel-account.dto";
import { ImportCpanelAccountsDto } from "./dto/import-cpanel-accounts.dto";
import { CPANEL_CSV_MAX_BYTES } from "./cpanel-csv";
import { getClientIp } from "../../common/security/client-ip";
import { Permissions } from "../permissions/permissions.decorator";

interface AuthenticatedRequest extends Request {
  adminSessionId?: string;
  user?: AuthenticatedUser;
}

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly cpanelArchiveService: CpanelArchiveService,
  ) {}

  @Public()
  @Post("login")
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const session = await this.authService.login(
      dto.username,
      dto.password,
      dto.rememberMe,
      getClientIp(request),
    );
    const maxAgeMs = session.expiresAt.getTime() - Date.now();
    response.setHeader(
      "Set-Cookie",
      this.sessionCookie(session.token, dto.rememberMe ? maxAgeMs : SESSION_DURATION_MS),
    );
    return { username: session.username, expiresAt: session.expiresAt };
  }

  @Public()
  @Get("registration/branches")
  registrationBranches() {
    return this.authService.listRegistrationBranches();
  }

  @Public()
  @Get("registration/departments")
  registrationDepartments() {
    return this.authService.listRegistrationDepartments();
  }

  @Public()
  @Post("registration/code")
  requestRegistrationCode(@Body() dto: RequestRegistrationCodeDto) {
    return this.authService.requestRegistrationCode(dto);
  }

  @Public()
  @Post("registration/complete")
  completeRegistration(@Body() dto: CompleteRegistrationDto) {
    return this.authService.completeRegistration(dto);
  }

  @Public()
  @Post("password-reset/request")
  requestPasswordReset(@Body() dto: RequestRegistrationCodeDto) {
    return this.authService.requestPasswordReset(dto);
  }

  @Public()
  @Post("password-reset/complete")
  completePasswordReset(@Body() dto: CompletePasswordResetDto) {
    return this.authService.completePasswordReset(dto);
  }

  @Get("me")
  async me(@Req() request: AuthenticatedRequest) {
    if (!request.adminSessionId) throw new UnauthorizedException("Authentication required");
    return this.authService.getSettings(request.adminSessionId);
  }

  @Get("settings")
  settings(@Req() request: AuthenticatedRequest) {
    if (!request.adminSessionId) throw new UnauthorizedException("Authentication required");
    return this.authService.getSettings(request.adminSessionId);
  }

  @Permissions("users.view")
  @Get("users")
  listUsers(@Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return this.authService.listUsers(request.user);
  }

  @Permissions("cpanel.view")
  @Get("cpanel/accounts")
  listCpanelAccounts(
    @Req() request: AuthenticatedRequest,
    @Query("prefix") prefix?: string,
    @Query("search") search?: string,
  ) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return this.cpanelArchiveService.listAccounts(request.user, prefix, search);
  }

  @Permissions("cpanel.view")
  @Get("cpanel/assignment-emails")
  searchCpanelAssignmentEmails(
    @Req() request: AuthenticatedRequest,
    @Query("search") search?: string,
  ) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return this.cpanelArchiveService.searchAssignmentEmails(request.user, search);
  }

  @Permissions("cpanel.manage")
  @Post("cpanel/accounts")
  addCpanelAccount(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateCpanelAccountDto,
  ) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return this.cpanelArchiveService.addAccount(request.user, dto.email, dto.displayName);
  }

  @Permissions("cpanel.manage")
  @Post("cpanel/accounts/import")
  importCpanelAccounts(
    @Req() request: AuthenticatedRequest,
    @Body() dto: ImportCpanelAccountsDto,
  ) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return this.cpanelArchiveService.importAccounts(request.user, dto.emails);
  }

  @Permissions("cpanel.manage")
  @Post("cpanel/accounts/import-csv")
  @UseInterceptors(FileInterceptor("file", {
    limits: { fileSize: CPANEL_CSV_MAX_BYTES, files: 1 },
  }))
  importCpanelCsv(
    @Req() request: AuthenticatedRequest,
    @UploadedFile() file?: { originalname: string; buffer: Buffer },
  ) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    if (!file) throw new BadRequestException("يرجى اختيار ملف CSV.");
    return this.cpanelArchiveService.importCsv(request.user, file);
  }

  @Permissions("cpanel.manage")
  @Delete("cpanel/accounts/:username")
  deleteCpanelAccount(
    @Req() request: AuthenticatedRequest,
    @Param("username") username: string,
  ) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return this.cpanelArchiveService.deleteAccount(request.user, username);
  }

  @Permissions("users.create")
  @Post("users")
  createUser(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateLocalUserDto,
  ) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return this.authService.createUser(request.user, dto);
  }

  @Permissions("tickets.create", "tickets.progress", "users.view")
  @Post("employees")
  createEmployee(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateEmployeeDto,
  ) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return this.authService.createEmployeeAccount(request.user, dto);
  }

  @Permissions("users.edit")
  @Patch("users/:id")
  updateUser(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() dto: UpdateLocalUserDto,
  ) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return this.authService.updateUser(request.user, id, dto);
  }

  @Permissions("users.delete")
  @Delete("users/:id")
  deleteUser(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() dto: DeleteLocalUserDto,
  ) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return this.authService.deleteUser(request.user, id, dto.permanentlyAfter30Days);
  }

  @Permissions("users.view")
  @Get("admins")
  listAdmins(@Req() request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return this.authService.listAdmins(request.user);
  }

  @Permissions("users.manage_branches")
  @Put("admins/:id/branch")
  updateAdminBranch(
    @Req() request: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() dto: UpdateAdminBranchDto,
  ) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return this.authService.updateAdminBranch(request.user, id, dto);
  }

  @Put("settings")
  async updateSettings(
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpdateSettingsDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!request.adminSessionId) {
      throw new UnauthorizedException("Authentication required");
    }
    const result = await this.authService.updateSettings(request.adminSessionId, dto);
    response.setHeader("Set-Cookie", this.sessionCookie("", 0));
    return result;
  }

  @Post("logout")
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (request.adminSessionId) {
      await this.authService.logout(request.adminSessionId);
    }
    response.setHeader("Set-Cookie", this.sessionCookie("", 0));
    return { status: "ok" };
  }

  private sessionCookie(token: string, maxAgeMs: number) {
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    return `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/api/v1; Max-Age=${Math.floor(
      maxAgeMs / 1000,
    )}${secure}`;
  }
}
