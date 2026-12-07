import { z } from "zod";

/** GitHub naming rules, used to validate every owner/repo coming from a URL or a form. */
export const ownerSchema = z
  .string()
  .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/, "Invalid GitHub account name.");

export const repoNameSchema = z
  .string()
  .regex(/^[A-Za-z0-9._-]{1,100}$/, "Invalid repository name.")
  .refine((v) => v !== "." && v !== "..", "Invalid repository name.");

export const repoRefSchema = z.object({ owner: ownerSchema, repo: repoNameSchema });

export const mergeInputSchema = repoRefSchema.extend({
  number: z.number().int().positive().max(10_000_000),
  headSha: z.string().regex(/^[0-9a-f]{40}$/, "Invalid commit SHA."),
});

export const botCommandInputSchema = repoRefSchema.extend({
  number: z.number().int().positive().max(10_000_000),
  command: z.enum(["rebase", "recreate"]),
});

export type RepoRefInput = z.infer<typeof repoRefSchema>;
export type MergeInput = z.infer<typeof mergeInputSchema>;
