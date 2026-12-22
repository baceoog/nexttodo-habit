import { readFileSync, writeFileSync } from "node:fs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const path = "dist/plugin.zip";
const files = unzipSync(readFileSync(path));
const notices = ["LICENSE", "node_modules/fflate/LICENSE"].map(file => readFileSync(file, "utf8").trim());
for (const name of ["README.md", "README.en.md"]) {
  const text = strFromU8(files[name]).replace(/<!-- github -->[\s\S]*?<!-- endgithub -->/g, "").trim();
  // Keep both original licenses in the ZIP without duplicating them in the Chinese introduction.
  const licenses = name === "README.en.md" ? `\n\n### MIT\n\n${notices[0]}\n\n### fflate\n\n${notices[1]}` : "";
  files[name] = strToU8(text + licenses + "\n");
  writeFileSync(`dist/plugin/${name}`, files[name]);
}
const screenshots = Object.keys(files).filter(name => /\.(png|jpe?g|webp)$/i.test(name));
if (screenshots.length !== 1 || screenshots[0] !== "docs/overview.webp") throw Error("Expected only the demo screenshot");
writeFileSync(path, zipSync(files, { level: 0 }));
