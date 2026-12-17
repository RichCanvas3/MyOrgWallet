// ONE ORGANIZATION WITH SEVERAL SITES (a church with campuses, a charity with chapters): whoever is named at two or more of its sites
// serves the whole organization, so the organization over the sites names them too; each site keeps them as well. Somebody whose
// role is the site's own ("Campus Pastor") is left to the sites. Used by the church load (scripts/load.ts) so later loads keep it so.
import type { Named } from "./profile/community";

/** The relation kinds that make one profile a part of another. */
export const PART_OF = new Set(["site-of", "parent", "chapter", "subsidiary"]);
/** A role that belongs to one site, not to the whole. */
export const SITE_ROLE = /\b(?:campus|site|location)\b/i;

const unique = <T>(items: T[], key: (t: T) => string) => [...new Map(items.map((t) => [key(t), t])).values()];

/** The organization over each site, for organizations with two or more sites among `profiles`. */
export function sitesOver(profiles: { id: string; relations: { kind: string; target: string }[] }[]): Map<string, string> {
  const ids = new Set(profiles.map((p) => p.id)), over = new Map<string, string>(), count = new Map<string, number>();
  for (const p of profiles) {
    const top = p.relations.find((r) => PART_OF.has(r.kind) && ids.has(r.target) && r.target !== p.id)?.target;
    if (top) { over.set(p.id, top); count.set(top, (count.get(top) ?? 0) + 1); }
  }
  for (const [site, top] of over) if ((count.get(top) ?? 0) < 2) over.delete(site);
  return over;
}

type At = { profile: string; found: Named[]; photo: string; duties: string; role: string; board: boolean; url: string };
/** Adds each person named at two or more sites of one organization to that organization too, with every place that named them. */
export function liftShared<Q extends { at: At[] }>(people: Q[], over: Map<string, string>): { people: Q[]; lifted: number } {
  let lifted = 0;
  const next = people.map((q) => {
    const byTop = new Map<string, At[]>();
    for (const a of q.at) { const top = over.get(a.profile); if (top) byTop.set(top, [...byTop.get(top) ?? [], a]); }
    let at = q.at;
    for (const [top, here] of byTop) {
      if (here.length < 2 || here.some((a) => SITE_ROLE.test(a.role))) continue;
      const has = at.find((a) => a.profile === top), all = has ? [has, ...here] : here;
      const roles = all.map((a) => a.role).filter(Boolean), role = roles.sort((x, y) => roles.filter((r) => r === y).length - roles.filter((r) => r === x).length)[0] ?? "";
      const whole: At = { ...all[0]!, profile: top, role, board: all.some((a) => a.board), photo: all.find((a) => a.photo)?.photo ?? "", duties: all.find((a) => a.duties)?.duties ?? "",
        url: all.find((a) => a.url)?.url ?? "", found: unique(all.flatMap((a) => a.found), (f) => [f.source, f.url ?? "", f.role ?? ""].join("|")) };
      at = [...at.filter((a) => a !== has), whole];
      lifted++;
    }
    return at === q.at ? q : { ...q, at };
  });
  return { people: next, lifted };
}
