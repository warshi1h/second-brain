import { NextResponse } from "next/server";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface SupabaseHealthResponse {
  readonly status: "ok" | "unconfigured" | "error" | "unreachable";
  readonly configured: boolean;
  readonly clientInitialized: boolean;
  readonly reachable: boolean;
  readonly checkedAt: string;
}

function buildResponse(payload: SupabaseHealthResponse, statusCode: number) {
  return NextResponse.json(payload, {
    status: statusCode,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

export async function GET() {
  const checkedAt = new Date().toISOString();
  const env = getSupabaseEnv();

  if (!env) {
    return buildResponse(
      {
        status: "unconfigured",
        configured: false,
        clientInitialized: false,
        reachable: false,
        checkedAt,
      },
      503,
    );
  }

  let clientInitialized = false;
  try {
    await createClient();
    clientInitialized = true;
  } catch {
    return buildResponse(
      {
        status: "error",
        configured: true,
        clientInitialized: false,
        reachable: false,
        checkedAt,
      },
      500,
    );
  }

  let reachable = false;
  try {
    const healthEndpoint = new URL("/auth/v1/health", env.url);
    const response = await fetch(healthEndpoint, {
      method: "GET",
      headers: {
        apikey: env.publishableKey,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    reachable = response.ok;
  } catch {
    reachable = false;
  }

  return buildResponse(
    {
      status: reachable ? "ok" : "unreachable",
      configured: true,
      clientInitialized,
      reachable,
      checkedAt,
    },
    reachable ? 200 : 503,
  );
}
