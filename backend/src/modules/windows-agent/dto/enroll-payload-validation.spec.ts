import "reflect-metadata";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import { EnrollAgentDto } from "./enroll-agent.dto";

const validPayload = () => ({
  installId: "11111111-1111-4111-8111-111111111111",
  computerName: "PC-1",
  agentVersion: "1.1.0",
  macAddresses: ["b4:2e:99:11:22:33"],
});

function errorsFor(payload: Record<string, unknown>) {
  const dto = plainToInstance(EnrollAgentDto, payload);
  return validateSync(dto, { whitelist: true, forbidUnknownValues: false });
}

describe("EnrollAgentDto validation (automatic enrollment)", () => {
  it("accepts a complete enrollment payload without any enrollment token", () => {
    expect(errorsFor(validPayload())).toEqual([]);
  });

  it("cannot accept an enrollmentToken field at all", () => {
    // The token requirement was removed from the design, not bypassed: the DTO
    // has no such field, so an old Agent that still sends one is harmless — the
    // global ValidationPipe (`whitelist: true`) strips it before it reaches code.
    const instance = plainToInstance(EnrollAgentDto, {
      ...validPayload(),
      enrollmentToken: "t".repeat(43),
    }) as unknown as Record<string, unknown>;
    expect(validateSync(instance as object, { whitelist: true, forbidUnknownValues: false })).toEqual([]);
    expect(instance.enrollmentToken).toBeUndefined();
  });

  it("requires a UUID install id so an Agent cannot be enrolled under an arbitrary identifier", () => {
    const errors = errorsFor({ ...validPayload(), installId: "not-a-uuid" });

    expect(errors.some((error) => error.property === "installId")).toBe(true);
  });

  it("rejects a payload without MAC addresses", () => {
    const errors = errorsFor({ ...validPayload(), macAddresses: undefined });

    expect(errors.some((error) => error.property === "macAddresses")).toBe(true);
  });

  it("rejects a MAC address that is not a valid hardware address", () => {
    const errors = errorsFor({ ...validPayload(), macAddresses: ["not-a-mac"] });

    expect(errors.some((error) => error.property === "macAddresses")).toBe(true);
  });

  it("bounds the self-reported identity fields", () => {
    expect(errorsFor({ ...validPayload(), biosSerial: "PF2ABC12", physicalMacAddresses: ["b4:2e:99:11:22:33"] }))
      .toEqual([]);
    const serialErrors = errorsFor({ ...validPayload(), biosSerial: "s".repeat(201) });
    expect(serialErrors.some((error) => error.property === "biosSerial")).toBe(true);
    const nameErrors = errorsFor({ ...validPayload(), computerName: "n".repeat(201) });
    expect(nameErrors.some((error) => error.property === "computerName")).toBe(true);
  });
});
