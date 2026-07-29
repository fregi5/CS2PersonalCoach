import { readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

async function files(root) {
  const result = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) result.push(...await files(path));
    else if (path.endsWith(".ts")) result.push(path);
  }
  return result;
}

for (const path of await files("src")) {
  const checked = spawnSync(process.execPath, ["--experimental-strip-types", "--check", path], { stdio: "inherit" });
  if (checked.status !== 0) process.exit(checked.status ?? 1);
}
