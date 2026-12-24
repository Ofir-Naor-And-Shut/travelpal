// LLM proxy for the in-app trip assistant.
//
// The browser owns the tool loop — this function is a thin, stateless pass to
// whichever model provider is configured, so the LLM API key never ships in
// client JS. It speaks one normalized shape to the client (OpenAI-style
// messages + tools in, { content, tool_calls } out) and adapts to each
// provider internally, so swapping Groq ⇄ OpenAI ⇄ Anthropic is a secrets
// change, not a client rewrite.
//
// The gateway checks JWTs; checkUsage verifies a signed-in account before billing.
//
// Secrets (set with `supabase secrets set`):
//   AGENT_PROVIDER   groq | openai | anthropic   (default: groq)
//   AGENT_MODEL      model id for that provider   (has a per-provider default)
//   GROQ_API_KEY / OPENAI_API_KEY / ANTHROPIC_API_KEY — only the active one

import { checkUsage } from '../_shared/usage.js';

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Keeps a runaway or oversized conversation from turning into a surprise bill:
// only the tail of the history is ever forwarded, and the model can't ramble.
const MAX_MESSAGES = 24;
const MAX_TOKENS = 1024;

const DEFAULT_MODEL: Record<string, string> = {
  groq: "openai/gpt-oss-20b",
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-haiku-latest",
};

type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};
type Message = {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
};
type Normalized = { content: string; tool_calls: ToolCall[] };

// --- OpenAI-compatible providers (Groq + OpenAI share this exact shape) -----

async function callOpenAICompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  messages: Message[],
  tools: unknown[],
): Promise<Normalized> {
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages,
      tools: tools?.length ? tools : undefined,
      tool_choice: tools?.length ? "auto" : undefined,
      temperature: 0.2,
      max_tokens: MAX_TOKENS,
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Provider ${res.status}: ${detail}`);
  }

  const data = await res.json();
  const msg = data.choices?.[0]?.message ?? {};
  return {
    content: msg.content ?? "",
    tool_calls: Array.isArray(msg.tool_calls) ? msg.tool_calls : [],
  };
}

// --- Anthropic (different message + tool schema; translated in and out) -----

async function callAnthropic(
  apiKey: string,
  model: string,
  messages: Message[],
  tools: Array<{
    function: { name: string; description?: string; parameters?: unknown };
  }>,
): Promise<Normalized> {
  // Anthropic takes the system prompt out-of-band and uses content blocks for
  // tool use / results rather than the OpenAI role+tool_call_id convention.
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content ?? "")
    .join("\n\n");

  const converted = messages
    .filter((m) => m.role !== "system")
    .map((m) => {
      if (m.role === "assistant" && m.tool_calls?.length) {
        return {
          role: "assistant",
          content: [
            ...(m.content ? [{ type: "text", text: m.content }] : []),
            ...m.tool_calls.map((tc) => ({
              type: "tool_use",
              id: tc.id,
              name: tc.function.name,
              input: safeParse(tc.function.arguments),
            })),
          ],
        };
      }
      if (m.role === "tool") {
        return {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: m.tool_call_id,
              content: m.content ?? "",
            },
          ],
        };
      }
      return { role: m.role, content: m.content ?? "" };
    });

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      system: system || undefined,
      messages: converted,
      max_tokens: MAX_TOKENS,
      temperature: 0.2,
      tools: tools?.length
        ? tools.map((t, i) => ({
            name: t.function.name,
            description: t.function.description,
            input_schema: t.function.parameters,
            // Cache the stable tool block (last entry marks the breakpoint) so
            // repeated calls in a turn aren't re-billed for the whole schema.
            ...(i === tools.length - 1
              ? { cache_control: { type: "ephemeral" } }
              : {}),
          }))
        : undefined,
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Provider ${res.status}: ${detail}`);
  }

  const data = await res.json();
  const blocks: Array<Record<string, unknown>> = data.content ?? [];
  const text = blocks
    .filter((b) => b.type === "text")
    .map((b) => b.text as string)
    .join("");
  const tool_calls: ToolCall[] = blocks
    .filter((b) => b.type === "tool_use")
    .map((b) => ({
      id: b.id as string,
      type: "function",
      function: {
        name: b.name as string,
        arguments: JSON.stringify(b.input ?? {}),
      },
    }));
  return { content: text, tool_calls };
}

function safeParse(s: string) {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method !== 'POST') return json({ error: 'POST required' }, 405);
  try {
    if (!req.headers.get("Authorization")) {
      return json({ error: "Missing Authorization header" }, 401);
    }

    const { messages, tools } = (await req.json().catch(() => null)) ?? {};
    if (!Array.isArray(messages) || messages.length === 0 || (tools != null && !Array.isArray(tools))) {
      return json({ error: "messages array is required" }, 400);
    }

    const provider = (Deno.env.get("AGENT_PROVIDER") ?? "groq").toLowerCase();
    const model = Deno.env.get("AGENT_MODEL") ?? DEFAULT_MODEL[provider];
    const trimmed: Message[] = messages.slice(-MAX_MESSAGES);
    const keyName = provider === 'anthropic' ? 'ANTHROPIC_API_KEY' : provider === 'openai' ? 'OPENAI_API_KEY' : 'GROQ_API_KEY';
    const key = Deno.env.get(keyName);
    if (!key) return json({ error: 'Assistant unavailable' }, 503);
    if (new TextEncoder().encode(JSON.stringify([trimmed, tools])).length > 128 * 1024) {
      return json({ error: 'Conversation too large' }, 413);
    }
    const denied = await checkUsage(req, 'ai', corsHeaders, Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!);
    if (denied) return denied;

    let result: Normalized;
    if (provider === "anthropic") {
      result = await callAnthropic(key, model, trimmed, tools ?? []);
    } else if (provider === "openai") {
      result = await callOpenAICompatible(
        "https://api.openai.com/v1",
        key,
        model,
        trimmed,
        tools ?? [],
      );
    } else {
      result = await callOpenAICompatible(
        "https://api.groq.com/openai/v1",
        key,
        model,
        trimmed,
        tools ?? [],
      );
    }

    return json(result);
  } catch (err) {
    // Provider errors arrive as "Provider <status>: <body>"; a 429 (or a body
    // that names a rate/token limit) means the account's tokens are spent for
    // now, which the client turns into a specific, informative message.
    const msg = err instanceof Error ? err.message : String(err);
    const m = msg.match(/^Provider (\d+): ([\s\S]*)$/);
    const status = m ? Number(m[1]) : 0;
    console.error('agent-chat request failed', status);
    const body = m ? m[2] : msg;
    if (
      status === 429 ||
      /rate.?limit|insufficient_quota|tokens?\s*per/i.test(body)
    ) {
      return json(
        {
          error: "The assistant is out of tokens right now.",
          code: "rate_limited",
        },
        429,
      );
    }
    return json({ error: "Agent request failed" }, 502);
  }
});
