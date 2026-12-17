import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const root = new URL("./", import.meta.url);
const dist = new URL("dist/", root);
const pkg = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
mkdirSync(dist, { recursive: true });
for (const name of pkg.files) {
  copyFileSync(new URL(name, root), new URL(name, dist));
}
const { name, version, type, main, openclaw, peerDependencies } = pkg;
writeFileSync(new URL("package.json", dist), JSON.stringify({
  name, version, type, main, openclaw, peerDependencies,
}, null, 2) + "\n");
