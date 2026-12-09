import { validateSync } from "class-validator";
import { UserRole } from "@prisma/client";
import { CompletePasswordResetDto } from "./dto/complete-password-reset.dto";
import { CompleteRegistrationDto } from "./dto/complete-registration.dto";
import { CreateLocalUserDto } from "./dto/create-local-user.dto";
import { UpdateLocalUserDto } from "./dto/update-local-user.dto";
import { UpdateSettingsDto } from "./dto/update-settings.dto";

const passwordDtoCases: Array<{
  name: string;
  field: string;
  build: (password: string) => object;
}> = [
  {
    name: "registration",
    field: "password",
    build: (password) =>
      Object.assign(new CompleteRegistrationDto(), {
        email: "person@example.com",
        code: "123456",
        fullName: "Example Person",
        password,
        branch: "Main",
        department: "IT",
      }),
  },
  {
    name: "password reset",
    field: "password",
    build: (password) =>
      Object.assign(new CompletePasswordResetDto(), {
        email: "person@example.com",
        code: "123456",
        password,
      }),
  },
  {
    name: "local user creation",
    field: "password",
    build: (password) =>
      Object.assign(new CreateLocalUserDto(), {
        username: "person",
        fullName: "Example Person",
        password,
        role: UserRole.EMPLOYEE,
      }),
  },
  {
    name: "local user update",
    field: "password",
    build: (password) => Object.assign(new UpdateLocalUserDto(), { password }),
  },
  {
    name: "settings password change",
    field: "newPassword",
    build: (newPassword) =>
      Object.assign(new UpdateSettingsDto(), {
        currentPassword: "old-password",
        username: "person",
        newPassword,
      }),
  },
];

describe.each(passwordDtoCases)("$name password validation", ({ build, field }) => {
  it("accepts a six-character password", () => {
    const errors = validateSync(build("abc123")).filter((error) => error.property === field);
    expect(errors).toHaveLength(0);
  });

  it("rejects a password shorter than six characters", () => {
    const errors = validateSync(build("abc12")).filter((error) => error.property === field);
    expect(errors).toHaveLength(1);
    expect(errors[0].constraints).toHaveProperty("minLength");
  });
});
