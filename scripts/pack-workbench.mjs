// Builds the package people install: `node scripts/pack-workbench.mjs` after `bun run workbench:build`.
// It holds the compiled command only, so nobody has to build this repository to use the workbench.
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cli = join(root, "packages/cli");
if (!existsSync(join(cli, "dist/cli.js"))) {
  throw new Error("先运行 bun run workbench:build");
}
const { version, description } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const source = JSON.parse(readFileSync(join(cli, "package.json"), "utf8"));

const stage = mkdtempSync(join(tmpdir(), "omw-pack-"));
const out = join(root, "release");
try {
  for (const name of ["omw.mjs", "hyperframes.mjs"]) {
    cpSync(join(cli, "bin", name), join(stage, "bin", name));
  }
  cpSync(join(cli, "dist"), join(stage, "dist"), { recursive: true });
  // Rendered files carry the version of HyperFrames that made them. The renderer reads it from the
  // nearest HyperFrames manifest, and the package itself has the workbench's own name and version.
  writeFileSync(
    join(stage, "dist/package.json"),
    `${JSON.stringify({ name: source.name, version: source.version, type: source.type })}\n`,
  );
  for (const name of ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md", "README.md"]) {
    cpSync(join(root, name), join(stage, name));
  }
  const manifest = {
    name: "open-media-workbench",
    version,
    description,
    license: "Apache-2.0",
    type: source.type,
    // Only `omw`: many readers already have the `hyperframes` command from HyperFrames itself.
    bin: { omw: "bin/omw.mjs" },
    files: ["bin", "dist", "NOTICE", "THIRD_PARTY_NOTICES.md"],
    engines: source.engines,
    dependencies: source.dependencies,
    optionalDependencies: source.optionalDependencies,
  };
  writeFileSync(join(stage, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  mkdirSync(out, { recursive: true });
  const args = ["pack", "--pack-destination", out, "--loglevel", "error"];
  const packed = execFileSync("npm", args, { cwd: stage, encoding: "utf8" }).trim();
  // The same name every release, so the address in the README never changes.
  const file = "open-media-workbench.tgz";
  renameSync(join(out, packed), join(out, file));
  console.log(join("release", file));
} finally {
  rmSync(stage, { recursive: true, force: true });
}
