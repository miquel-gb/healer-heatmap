import { ping } from "./ping";
import { measureCost } from "./measureCost";
import { rankings } from "./rankings";
import { compSemantics } from "./compSemantics";
import { kill } from "./kill";
import { casts } from "./casts";
import { discoverCds } from "./discoverCds";
import { discoverBossAbilities } from "./discoverBossAbilities";
import { bossEvents } from "./bossEvents";
import { genCatalogs } from "./genCatalogs";
import { icons } from "./icons";
import { damageGraph } from "./damageGraph";

const commands: Record<string, (args: string[]) => Promise<void>> = {
  ping: () => ping(),
  "measure-cost": (args) => measureCost(args),
  rankings: (args) => rankings(args),
  "comp-semantics": (args) => compSemantics(args),
  kill: (args) => kill(args),
  casts: (args) => casts(args),
  "discover-cds": (args) => discoverCds(args),
  "discover-boss-abilities": (args) => discoverBossAbilities(args),
  "boss-events": (args) => bossEvents(args),
  "gen-catalogs": () => genCatalogs(),
  icons: (args) => icons(args),
  "damage-graph": (args) => damageGraph(args),
};

const [cmd, ...args] = process.argv.slice(2);
const fn = cmd ? commands[cmd] : undefined;
if (!fn) {
  console.error(`Usage: pnpm tools <${Object.keys(commands).join(" | ")}>`);
  process.exitCode = 1;
} else {
  fn(args).catch((err: unknown) => {
    console.error(err instanceof Error ? `${err.name}: ${err.message}` : err);
    process.exitCode = 1;
  });
}
