/** JSON schema sent to the model as the response format. */
export const WORKSHOP_NOTES_SCHEMA = {
  type: "object",
  properties: {
    assemblyNotes: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 5 },
    cuttingInstructions: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 5 },
  },
  required: ["assemblyNotes", "cuttingInstructions"],
  additionalProperties: false,
} as const;
