import { z } from "zod";

export const memberPassword = z
  .string()
  .min(15, "Use at least 15 characters.")
  .max(72, "Use at most 72 characters.")
  .regex(/[a-z]/, "Include a lowercase letter.")
  .regex(/[A-Z]/, "Include an uppercase letter.")
  .regex(/[0-9]/, "Include a number.")
  .refine(value=>new TextEncoder().encode(value).length<=72,"Password must fit the 72-byte hashing limit.");
