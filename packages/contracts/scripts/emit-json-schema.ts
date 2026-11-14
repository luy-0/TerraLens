import { mkdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { contractSchemas } from '../src/registry.js';

const outputDir = new URL('../json-schema/', import.meta.url);
const outputPath = fileURLToPath(outputDir);

await rm(outputDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });

const names: string[] = [];

for (const [name, schema] of Object.entries(contractSchemas)) {
  if (!schema) {
    throw new Error(`Schema ${name} is missing`);
  }
  names.push(name);
  const document = {
    $schema: 'http://json-schema.org/draft-07/schema#',
    ...schema,
  };
  await writeFile(
    new URL(`${name}.json`, outputDir),
    `${JSON.stringify(document, null, 2)}\n`,
    'utf8',
  );
}

await writeFile(
  new URL('manifest.json', outputDir),
  `${JSON.stringify(
    {
      note: '由 packages/contracts/scripts/emit-json-schema.ts 生成，请勿手改。',
      draft: 'http://json-schema.org/draft-07/schema#',
      schemas: names.map((name) => `${name}.json`),
    },
    null,
    2,
  )}\n`,
  'utf8',
);

console.log(`Generated ${names.length} JSON Schema files in ${outputPath}`);
