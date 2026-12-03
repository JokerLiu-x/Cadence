import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const releaseBase = "https://47.83.163.12/releases";
const feed = `${releaseBase}/metadata.json`;
const [buildDir, destination, ...extra] = process.argv.slice(2);
if (!buildDir || !destination || extra.length) {
  throw new Error("Usage: node tools/release/scripts/cadence-windows-assets.ts <tools-pack --dir> <new release output directory>");
}

const releaseRoot = resolve(buildDir, "out/win/namespaces/default");
const config = JSON.parse(await readFile(join(releaseRoot, "open-design-config.json"), "utf8"));
const version = config.appVersion;
if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version) ||
  config.namespace !== "default" || config.namespaceBaseRoot != null || config.updateMetadataUrl !== feed) {
  throw new Error("Expected a stable portable Cadence Windows build bound to the public release feed.");
}

const output = resolve(destination);
const origin = `${releaseBase}/v${version}`;
const artifacts = [
  {
    kind: "installer",
    source: join(releaseRoot, "builder/Cadence-default-setup.exe"),
    name: `Cadence-${version}-Windows-x64.exe`,
  },
  {
    kind: "payload",
    source: join(releaseRoot, "payload/Cadence-default-payload.7z"),
    name: `Cadence-${version}-Windows-x64-payload.7z`,
  },
];

async function describeArtifact({ source, name }: (typeof artifacts)[number]) {
  const { size } = await stat(source);
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(source)) hash.update(chunk);
  return { name, size, sha256: hash.digest("hex"), url: `${origin}/${name}` };
}

const entries = await Promise.all(artifacts.map(async (artifact) => ({
  ...artifact, descriptor: await describeArtifact(artifact),
})));
await mkdir(output);
for (const { source, name, descriptor } of entries) {
  await copyFile(source, join(output, name), constants.COPYFILE_EXCL);
  await writeFile(join(output, `${name}.sha256`), `${descriptor.sha256}  ${name}\n`, { flag: "wx" });
}
await writeFile(join(output, "metadata.json"), JSON.stringify({
  channel: "stable",
  releaseVersion: version,
  platforms: {
    win: {
      enabled: true,
      arch: "x64",
      artifacts: Object.fromEntries(entries.map(({ kind, descriptor }) => [kind, descriptor])),
    },
  },
}, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify({ tag: `v${version}`, output, feed }));
