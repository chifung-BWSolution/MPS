// Export RPCs authorize the verified caller. Ingestion uses a separate secret.
export function requiredEnv(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`missing_${name.toLowerCase()}`);
  return value;
}

export function corsHeaders(request: Request) {
  const origin = request.headers.get("origin") || "";
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
  if (origin) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

/** OPTIONS preflight response. Every handler must return this before method checks. */
export function preflight(request: Request) {
  return new Response("ok", { headers: corsHeaders(request) });
}

export function json(request: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(request), "Content-Type": "application/json; charset=utf-8" },
  });
}

/** Verify the bearer token and return the Auth user id, or throw. */
export async function authenticate(request: Request): Promise<{ id: string }> {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) throw new Error("unauthorized");
  const response = await fetch(`${requiredEnv("SUPABASE_URL")}/auth/v1/user`, {
    headers: {
      Authorization: authorization,
      apikey: requiredEnv("SUPABASE_ANON_KEY"),
    },
  });
  if (response.status === 401 || response.status === 403) throw new Error("auth_token_rejected");
  if (!response.ok) throw new Error("auth_service_unavailable");
  const user = (await response.json()) as { id?: string };
  if (!user.id) throw new Error("auth_token_rejected");
  return { id: user.id };
}
