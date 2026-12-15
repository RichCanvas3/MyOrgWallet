// GLEIF Registration Authorities List, imported weekly into D1 (about 1,150 registries). It gives every registry a
// stable code, so a registration is "authority code + local ID" in any jurisdiction, with or without an LEI.
export type Authority = {
  code: string;
  name: string;
  organization: string | null;
  localName: string | null;
  website: string | null;
  jurisdictions: { country: string; countryCode: string; jurisdiction: string }[];
};

export async function importAuthorities(db: D1Database, fetcher: typeof fetch = fetch) {
  const last = await db.prepare("SELECT last_run FROM sync_state WHERE state = 'GLEIF:RA'").first<{ last_run: string }>();
  if (last && Date.now() - Date.parse(last.last_run) < 7 * 86400_000) return 0;
  const rows: Authority[] = [];
  for (let page = 1; page < 50; page++) {
    const url = new URL("https://api.gleif.org/api/v1/registration-authorities");
    url.searchParams.set("page[size]", "200");
    url.searchParams.set("page[number]", String(page));
    const res = await fetcher(url, { headers: { accept: "application/vnd.api+json" }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw Error(`GLEIF returned ${res.status}`);
    const body = (await res.json()) as { data: { attributes: any }[]; meta: { pagination: { lastPage: number } } };
    for (const { attributes: a } of body.data)
      rows.push({
        code: a.code,
        name: a.internationalName ?? a.code,
        organization: a.internationalOrganizationName ?? null,
        localName: a.localName ?? null,
        website: a.website ?? null,
        jurisdictions: a.jurisdictions ?? [],
      });
    if (page >= body.meta.pagination.lastPage) break;
  }
  if (rows.length < 500) throw Error("The GLEIF authorities list looks incomplete");
  const now = new Date().toISOString();
  const insert = db.prepare(
    `INSERT INTO registration_authorities (code, name, organization, local_name, website, country_code, jurisdictions, imported)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (code) DO UPDATE SET name = excluded.name,
     organization = excluded.organization, local_name = excluded.local_name, website = excluded.website,
     country_code = excluded.country_code, jurisdictions = excluded.jurisdictions, imported = excluded.imported`,
  );
  for (let i = 0; i < rows.length; i += 200)
    await db.batch(
      rows.slice(i, i + 200).map((r) =>
        insert.bind(r.code, r.name, r.organization, r.localName, r.website, r.jurisdictions[0]?.countryCode ?? null,
          JSON.stringify(r.jurisdictions), now),
      ),
    );
  await db
    .prepare(
      `INSERT INTO sync_state (state, phase, rows_written, last_run) VALUES ('GLEIF:RA', 'incremental', ?, ?)
       ON CONFLICT (state) DO UPDATE SET rows_written = excluded.rows_written, last_run = excluded.last_run, last_error = NULL`,
    )
    .bind(rows.length, now)
    .run();
  return rows.length;
}

export async function getAuthority(db: D1Database, code: string) {
  const r = await db.prepare("SELECT * FROM registration_authorities WHERE code = ?").bind(code).first<any>();
  return r ? toAuthority(r) : null;
}

export async function searchAuthorities(db: D1Database, text: string, limit = 20) {
  const like = "%" + text.trim().replace(/[%_]/g, " ") + "%";
  const { results } = await db
    .prepare(
      `SELECT * FROM registration_authorities WHERE code = ? OR country_code = ? OR name LIKE ? OR local_name LIKE ?
       OR jurisdictions LIKE ? ORDER BY code LIMIT ?`,
    )
    .bind(text.trim().toUpperCase(), text.trim().toUpperCase(), like, like, like, limit)
    .all<any>();
  return results.map(toAuthority);
}

function toAuthority(r: any): Authority {
  return {
    code: r.code,
    name: r.name,
    organization: r.organization,
    localName: r.local_name,
    website: r.website,
    jurisdictions: JSON.parse(r.jurisdictions),
  };
}
