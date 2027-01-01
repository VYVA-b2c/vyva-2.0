import type { Connect, Channel } from "./GuideRoutes";
const idSchema = {
  type: "object",
  properties: {
    id: { type: "string", description: "Exact ID returned by list_games" },
  },
  additionalProperties: false,
  required: ["id"],
} as const;
export const tools = {
  list_games: { type: "object", properties: {}, additionalProperties: false },
  show_brain_screen: idSchema,
} as const;
type Options = {
  signal: AbortSignal;
  language: string;
  onEnd: () => void;
  clientTools: Record<keyof typeof tools, (args: unknown) => Promise<object>>;
};
// Injection point only. No provider, API token or remote agent is configured.
// The authenticated adapter binds only these tools and closes the SDK on abort.
export function draftConnector(
  open: (options: Options) => Promise<Channel>,
): Connect {
  return ({ signal, language, tool, ended }) =>
    open({
      signal,
      language,
      onEnd: ended,
      clientTools: {
        list_games: (args) =>
          args &&
          !Array.isArray(args) &&
          typeof args === "object" &&
          Object.keys(args).length === 0
            ? tool("list_games", args)
            : Promise.resolve({ status: "invalid" }),
        show_brain_screen: (args) => tool("show_brain_screen", args),
      },
    });
}
