// Stands in for `zod/v3` in the app's build (vite.config.ts). Its only importer is
// @ai-sdk/provider-utils, which turns a Zod 3 schema into JSON Schema and reads nothing of
// zod/v3 but the names of its schema kinds, to compare them with a schema's `_def.typeName`.
// Nyxs' schemas are Zod 4, and the real module (all of Zod 3's classes) was about 98 KB of the
// app's start. With the same names here, a Zod 3 schema would still convert as before
// (zodV3Stub.test.ts checks them against the real ones).

const KINDS = [
  "ZodString",
  "ZodNumber",
  "ZodNaN",
  "ZodBigInt",
  "ZodBoolean",
  "ZodDate",
  "ZodSymbol",
  "ZodUndefined",
  "ZodNull",
  "ZodAny",
  "ZodUnknown",
  "ZodNever",
  "ZodVoid",
  "ZodArray",
  "ZodObject",
  "ZodUnion",
  "ZodDiscriminatedUnion",
  "ZodIntersection",
  "ZodTuple",
  "ZodRecord",
  "ZodMap",
  "ZodSet",
  "ZodFunction",
  "ZodLazy",
  "ZodLiteral",
  "ZodEnum",
  "ZodEffects",
  "ZodNativeEnum",
  "ZodOptional",
  "ZodNullable",
  "ZodDefault",
  "ZodCatch",
  "ZodPromise",
  "ZodBranded",
  "ZodPipeline",
  "ZodReadonly",
] as const;

export const ZodFirstPartyTypeKind: Readonly<Record<(typeof KINDS)[number], string>> = Object.freeze(
  Object.fromEntries(KINDS.map((k) => [k, k])) as Record<(typeof KINDS)[number], string>,
);
