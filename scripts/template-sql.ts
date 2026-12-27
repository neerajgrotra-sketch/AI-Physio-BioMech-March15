// ============================================================
// scripts/template-sql.ts
// ============================================================
// Step 5 (docs/NEW_EXERCISE.md): writes the migration that adds a movement's templates, from its file's `templates`
// (lib/exercises/movements/templateSql.ts). Prints it; save it as the next dated file in supabase/migrations/.
//
//   npx vite-node --config vitest.config.ts scripts/template-sql.ts elbow_flexion "v0.158.0: Bicep Curl, right and left."
//     > supabase/migrations/YYYYMMDDHHMMSS_bicep_curl.sql
//
// Only the movement's own rows; nothing about any person.
// ============================================================

import { REGISTRY } from "@/lib/exercises/movements";
import { templateSql } from "@/lib/exercises/movements/templateSql";

const [movement, note] = process.argv.slice(2);
const m = REGISTRY.find((d) => d.movement === movement);
if (!m) {
  console.error(`Usage: template-sql.ts <movement> "<note>"\nMovements: ${REGISTRY.map((d) => d.movement).join(", ")}`);
  process.exit(1);
}
process.stdout.write(templateSql(m, note ?? `Templates for ${m.name}.`));
