import type { z } from "zod";

export const TOOL_FAMILY_IDS = [
  "capture",
  "kinematics",
  "acoustics",
  "reconstruction",
  "optics",
  "privacy",
] as const;

export type ToolFamilyId = (typeof TOOL_FAMILY_IDS)[number];

export interface ToolExample {
  readonly title: string;
  readonly input: Readonly<Record<string, unknown>>;
}

export interface ToolContract<
  Name extends string = string,
  Shape extends z.ZodRawShape = z.ZodRawShape,
> {
  readonly name: Name;
  readonly title: string;
  readonly description: string;
  readonly family: ToolFamilyId;
  readonly hot: boolean;
  readonly cli: boolean;
  readonly cliPositional?: string;
  readonly idempotent: boolean;
  readonly readOnly: boolean;
  readonly returnsTargetContent: boolean;
  readonly inputShape: Shape;
  readonly inputSchema: z.ZodObject<Shape>;
  readonly examples: readonly ToolExample[];
}

export const defineToolContract = <
  Name extends string,
  Shape extends z.ZodRawShape,
>(
  spec: Omit<ToolContract<Name, Shape>, "inputSchema"> & {
    readonly schemaFactory: (shape: Shape) => z.ZodObject<Shape>;
  },
): ToolContract<Name, Shape> => {
  const { schemaFactory, ...rest } = spec;
  return Object.freeze({
    ...rest,
    inputSchema: schemaFactory(spec.inputShape),
  });
};
