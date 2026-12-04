import { getAccessToken } from "../server/wcl/auth";
import { clientFromEnv } from "../server/wcl/client";
import { RATE_LIMIT_ONLY_QUERY } from "../server/wcl/queries";
import { loadDevVars, mask } from "./env";

export async function ping(): Promise<void> {
  const env = loadDevVars();
  console.log(`client_id: ${mask(env.WCL_CLIENT_ID)}  client_secret: ${env.WCL_CLIENT_SECRET ? "(present, hidden)" : "(MISSING)"}`);
  const t = await getAccessToken({ clientId: env.WCL_CLIENT_ID ?? "", clientSecret: env.WCL_CLIENT_SECRET ?? "" });
  const days = ((t.expiresAt - Date.now()) / 86_400_000).toFixed(1);
  console.log(`token OK (expires in ${days} days)`);
  const client = clientFromEnv(env);
  const { rateLimit } = await client.query(RATE_LIMIT_ONLY_QUERY);
  if (!rateLimit) throw new Error("The response did not include rateLimitData");
  console.log("rateLimitData:", {
    limitPerHour: rateLimit.limitPerHour,
    pointsSpentThisHour: rateLimit.pointsSpentThisHour,
    pointsResetIn: rateLimit.pointsResetIn,
    pointsLeft: Number(rateLimit.pointsLeft.toFixed(2)),
  });
}
