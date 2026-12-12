import { z } from "zod";

export const NYSC_STATE_CODE_REGEX = /^[A-Z]{2}\/[0-9]{2,4}[A-Z]?\/[0-9]{4,6}$/;

export function normalizeStateCode(value: string): string {
  return value.trim().toUpperCase();
}

export const stateCodeSchema = z
  .string()
  .trim()
  .transform((val) => val.toUpperCase())
  .refine((val) => !val.startsWith("MCAN-"), {
    message: "NYSC State Code must not be an MCAN Member ID (MCAN-SW-YYYY-XXXX)",
  })
  .refine((val) => NYSC_STATE_CODE_REGEX.test(val), {
    message:
      "Invalid NYSC State Code format. Expected format like LA/24A/1234 or OY/25B/0456",
  });

export const optionalStateCodeSchema = z.preprocess(
  (val) => (val === "" ? undefined : val),
  stateCodeSchema.optional()
);
