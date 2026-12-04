import { ping } from "./ping";
import { measureCost } from "./measureCost";

const commands: Record<string, (args: string[]) => Promise<void>> = {
  ping: () => ping(),
  "measure-cost": (args) => measureCost(args),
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
