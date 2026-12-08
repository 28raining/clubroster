import type { z } from "zod";

export type JsonSchema = Record<string, unknown>;

interface ZodCheck {
  kind: string;
  value?: number;
  inclusive?: boolean;
  regex?: RegExp;
}

interface ZodDefLike {
  typeName?: string;
  description?: string;
  innerType?: z.ZodTypeAny;
  schema?: z.ZodTypeAny;
  defaultValue?: () => unknown;
  checks?: ZodCheck[];
  values?: readonly string[];
  value?: unknown;
  type?: z.ZodTypeAny;
  valueType?: z.ZodTypeAny;
  options?: z.ZodTypeAny[];
  shape?: () => Record<string, z.ZodTypeAny>;
  minLength?: { value: number } | null;
  maxLength?: { value: number } | null;
  exactLength?: { value: number } | null;
}

function getDef(schema: z.ZodTypeAny): ZodDefLike {
  return (schema as unknown as { _def?: ZodDefLike })._def ?? {};
}

function isOptionalField(schema: z.ZodTypeAny): boolean {
  let cur: z.ZodTypeAny | undefined = schema;
  while (cur) {
    const def = getDef(cur);
    if (def.typeName === "ZodOptional" || def.typeName === "ZodDefault") {
      return true;
    }
    if (def.typeName === "ZodEffects" && def.schema) {
      cur = def.schema;
      continue;
    }
    if (def.typeName === "ZodNullable" && def.innerType) {
      cur = def.innerType;
      continue;
    }
    break;
  }
  return false;
}

function addNullable(schema: JsonSchema): JsonSchema {
  if (typeof schema.type === "string") {
    return { ...schema, type: [schema.type, "null"] };
  }
  if (Array.isArray(schema.type)) {
    return schema.type.includes("null") ? schema : { ...schema, type: [...schema.type, "null"] };
  }
  if (Array.isArray(schema.anyOf)) {
    return { ...schema, anyOf: [...schema.anyOf, { type: "null" }] };
  }
  return { anyOf: [schema, { type: "null" }] };
}

/**
 * Lightweight, zero-dependency Zod v3 -> OpenAPI 3.1 / JSON Schema converter.
 * Works identically on Cloudflare Workers and Node.js.
 */
export function zodToJsonSchema(schema: z.ZodTypeAny): JsonSchema {
  const def = getDef(schema);
  const typeName = def.typeName;
  const description = def.description;

  const withDesc = (out: JsonSchema): JsonSchema =>
    description && !out.description ? { description, ...out } : out;

  switch (typeName) {
    case "ZodOptional":
      return withDesc(def.innerType ? zodToJsonSchema(def.innerType) : {});

    case "ZodDefault": {
      const inner = def.innerType ? zodToJsonSchema(def.innerType) : {};
      const defaultVal = typeof def.defaultValue === "function" ? def.defaultValue() : undefined;
      return withDesc({
        ...inner,
        ...(defaultVal !== undefined ? { default: defaultVal } : {}),
      });
    }

    case "ZodNullable": {
      const inner = def.innerType ? zodToJsonSchema(def.innerType) : {};
      return withDesc(addNullable(inner));
    }

    case "ZodEffects":
      return withDesc(def.schema ? zodToJsonSchema(def.schema) : {});

    case "ZodString": {
      const out: JsonSchema = { type: "string" };
      for (const check of def.checks ?? []) {
        if (check.kind === "min" && typeof check.value === "number") out.minLength = check.value;
        else if (check.kind === "max" && typeof check.value === "number") out.maxLength = check.value;
        else if (check.kind === "email") out.format = "email";
        else if (check.kind === "url") out.format = "uri";
        else if (check.kind === "uuid") out.format = "uuid";
        else if (check.kind === "datetime") out.format = "date-time";
        else if (check.kind === "regex" && check.regex instanceof RegExp) {
          out.pattern = check.regex.source;
        }
      }
      return withDesc(out);
    }

    case "ZodNumber": {
      const out: JsonSchema = { type: "number" };
      for (const check of def.checks ?? []) {
        if (check.kind === "int") out.type = "integer";
        else if (check.kind === "min" && typeof check.value === "number") out.minimum = check.value;
        else if (check.kind === "max" && typeof check.value === "number") out.maximum = check.value;
      }
      return withDesc(out);
    }

    case "ZodBoolean":
      return withDesc({ type: "boolean" });

    case "ZodEnum":
      return withDesc({ type: "string", enum: [...(def.values ?? [])] });

    case "ZodLiteral": {
      const val = def.value;
      const litType =
        typeof val === "string"
          ? "string"
          : typeof val === "number"
            ? "number"
            : typeof val === "boolean"
              ? "boolean"
              : undefined;
      return withDesc({
        ...(litType ? { type: litType } : {}),
        const: val,
      });
    }

    case "ZodNull":
      return withDesc({ type: "null" });

    case "ZodArray": {
      const out: JsonSchema = {
        type: "array",
        items: def.type ? zodToJsonSchema(def.type) : {},
      };
      if (def.minLength && typeof def.minLength.value === "number") {
        out.minItems = def.minLength.value;
      }
      if (def.maxLength && typeof def.maxLength.value === "number") {
        out.maxItems = def.maxLength.value;
      }
      if (def.exactLength && typeof def.exactLength.value === "number") {
        out.minItems = def.exactLength.value;
        out.maxItems = def.exactLength.value;
      }
      return withDesc(out);
    }

    case "ZodRecord":
      return withDesc({
        type: "object",
        additionalProperties: def.valueType ? zodToJsonSchema(def.valueType) : true,
      });

    case "ZodUnion":
      return withDesc({
        anyOf: (def.options ?? []).map((opt) => zodToJsonSchema(opt)),
      });

    case "ZodObject": {
      const shape = typeof def.shape === "function" ? def.shape() : {};
      const properties: Record<string, JsonSchema> = {};
      const required: string[] = [];
      for (const [key, fieldSchema] of Object.entries(shape)) {
        properties[key] = zodToJsonSchema(fieldSchema);
        if (!isOptionalField(fieldSchema)) {
          required.push(key);
        }
      }
      return withDesc({
        type: "object",
        properties,
        ...(required.length > 0 ? { required } : {}),
      });
    }

    default:
      return withDesc({});
  }
}
