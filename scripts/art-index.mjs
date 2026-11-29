// Lists every picture in public/art as "group/id" into public/art/index.json,
// and every model in public/models into public/models/index.json, so the
// client only asks for files that exist. Run before each build.
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = 'public/art';
mkdirSync(root, { recursive: true });
const found = new Set();
for (const group of readdirSync(root)) {
  const dir = join(root, group);
  if (!statSync(dir).isDirectory()) continue;
  for (const file of readdirSync(dir)) {
    // Both sizes must exist before a picture counts.
    const m = /^(.+)-1080\.webp$/.exec(file);
    if (m && readdirSync(dir).includes(`${m[1]}.webp`)) found.add(`${group}/${m[1]}`);
  }
}
const list = [...found].sort();
writeFileSync(join(root, 'index.json'), JSON.stringify(list, null, 0) + '\n');
console.log(`art index: ${list.length} pictures`);

// Models: every .glb in public/models, by file name.
const models = 'public/models';
mkdirSync(models, { recursive: true });
const glbs = readdirSync(models)
  .filter((f) => f.endsWith('.glb'))
  .map((f) => f.slice(0, -4))
  .sort();
writeFileSync(join(models, 'index.json'), JSON.stringify(glbs) + '\n');
console.log(`model index: ${glbs.length} models`);
