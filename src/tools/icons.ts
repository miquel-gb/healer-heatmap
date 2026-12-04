import { clientFromEnv } from "../server/wcl/client";
import { abilityIconsQuery } from "../server/wcl/queries";
import { parseIcons } from "../server/steps/icons";
import { loadDevVars } from "./env";
import { saveFixture } from "./fixtures";

/** pnpm tools icons <abilityId...> [--save name]: ability icons from gameData. */
export async function icons(args: string[]): Promise<void> {
  const save = args.includes("--save") ? args[args.indexOf("--save") + 1] : undefined;
  const ids = args.filter((a, i) => /^\d+$/.test(a) && args[i - 1] !== "--save").map(Number);
  if (!ids.length) throw new Error("Usage: pnpm tools icons <abilityId...> [--save fixtureName]");
  const client = clientFromEnv(loadDevVars());
  const { data, rateLimit } = await client.query(abilityIconsQuery(ids));
  if (save) console.log(`saved ${saveFixture(save, data)}`);
  console.table(parseIcons(data, ids));
  console.log(`points left: ${rateLimit?.pointsLeft.toFixed(1)}`);
}
