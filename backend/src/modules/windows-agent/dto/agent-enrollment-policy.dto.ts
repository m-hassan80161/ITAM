import { IsBoolean } from "class-validator";

/**
 * Global automatic-enrollment switch. Reuses the existing
 * `agents.enrollment.manage` permission key (formerly "enrollment tokens"), so
 * no role assignment has to change.
 */
export class AgentEnrollmentPolicyDto {
  @IsBoolean()
  automaticEnrollmentEnabled: boolean;
}

/** Context supplied by the controller: never trusted for identity, audit only. */
export interface EnrollmentRequestContext {
  ipAddress?: string;
}
