import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { WHATSAPP_CONFIG_PUBLIC_COLUMNS } from "@/types";

// Migration 070 makes the token / key columns unreadable for the
// `authenticated` role with a column allow-list. These checks keep that
// true as later migrations add columns or re-run broad grants.

const migrationsDir = join(process.cwd(), "supabase", "migrations");
const migrations = readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => ({ name, sql: readFileSync(join(migrationsDir, name), "utf8") }));

const SECRET_COLUMNS: Record<string, string[]> = {
  whatsapp_config: ["access_token", "verify_token"],
  ai_configs: ["api_key", "embeddings_api_key"],
};

function stripComments(sql: string): string {
  return sql.replace(/--[^\n]*/g, "");
}

/** Every column the migrations create on `table`. */
function columnsOf(table: string): Set<string> {
  const cols = new Set<string>();
  for (const { sql } of migrations) {
    const clean = stripComments(sql);
    const create = new RegExp(
      `create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?(?:public\\.)?${table}\\s*\\(([\\s\\S]*?)\\n\\);`,
      "i",
    ).exec(clean);
    if (create) {
      for (const line of create[1].split("\n")) {
        const m = /^\s*([a-z_]+)\s+(?!key\b)[a-z]/i.exec(line);
        if (m && !/^(unique|primary|constraint|check|foreign)$/i.test(m[1])) cols.add(m[1]);
      }
    }
    const alters = clean.matchAll(
      new RegExp(`alter\\s+table\\s+(?:public\\.)?${table}\\b([\\s\\S]*?);`, "gi"),
    );
    for (const alter of alters) {
      for (const m of alter[1].matchAll(/add\s+column\s+(?:if\s+not\s+exists\s+)?([a-z_]+)/gi)) {
        cols.add(m[1]);
      }
    }
  }
  return cols;
}

/**
 * Columns granted by every `GRANT SELECT (...) ON <table> TO authenticated`
 * from the latest table-wide revoke onwards (070, then additions).
 */
function grantedColumns(table: string): { cols: string[] } {
  const revoke = new RegExp(
    `revoke\\s+select\\s+on\\s+(?:public\\.)?${table}\\s+from\\s+anon,\\s*authenticated`,
    "i",
  );
  const revokedIn = migrations.filter(({ sql }) => revoke.test(stripComments(sql))).at(-1);
  if (!revokedIn) throw new Error(`no table-wide revoke for ${table}`);
  const grant = new RegExp(
    `grant\\s+select\\s*\\(([^)]*)\\)\\s*on\\s+(?:public\\.)?${table}\\s+to\\s+authenticated`,
    "gi",
  );
  const cols = migrations
    .filter(({ name }) => name >= revokedIn.name)
    .flatMap(({ sql }) => [...stripComments(sql).matchAll(grant)])
    .flatMap((m) => m[1].split(",").map((c) => c.trim()).filter(Boolean));
  if (cols.length === 0) throw new Error(`no column grant for ${table}`);
  return { cols };
}

describe("secret columns stay server-only", () => {
  for (const table of Object.keys(SECRET_COLUMNS)) {
    it(`never grants ${table}'s secret columns to the browser`, () => {
      const { cols } = grantedColumns(table);
      for (const secret of SECRET_COLUMNS[table]) expect(cols).not.toContain(secret);
    });

    it(`lists every non-secret ${table} column in the grant`, () => {
      const { cols } = grantedColumns(table);
      const missing = [...columnsOf(table)].filter(
        (c) => !cols.includes(c) && !SECRET_COLUMNS[table].includes(c),
      );
      // A new column must be added to the GRANT SELECT list (or to the
      // secret list above) in a new migration, or the browser can't read it.
      expect(missing).toEqual([]);
    });

    it(`does not re-grant SELECT on the whole ${table} table later`, () => {
      const revoke = new RegExp(
        `revoke\\s+select\\s+on\\s+(?:public\\.)?${table}\\s+from\\s+anon,\\s*authenticated`,
        "i",
      );
      const revokedIn = migrations.filter(({ sql }) => revoke.test(stripComments(sql))).at(-1);
      expect(revokedIn).toBeDefined();
      const broad = new RegExp(
        `grant\\s+[a-z,\\s]*select[a-z,\\s]*on\\s+(all\\s+tables\\s+in\\s+schema\\s+public|(?:public\\.)?${table}\\b)\\s+to\\s+[a-z_,\\s]*authenticated`,
        "i",
      );
      const later = migrations
        .filter(({ name }) => name > revokedIn!.name)
        .filter(({ sql }) => broad.test(stripComments(sql)))
        .map(({ name }) => name);
      expect(later).toEqual([]);
    });
  }

  it("keeps the settings screen's column list inside the whatsapp_config grant", () => {
    const { cols } = grantedColumns("whatsapp_config");
    const used = WHATSAPP_CONFIG_PUBLIC_COLUMNS.split(",").map((c) => c.trim());
    expect(used.filter((c) => !cols.includes(c))).toEqual([]);
  });
});
