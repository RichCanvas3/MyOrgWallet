export type Entity = {
  state: string;
  entityId: string;
  name: string;
  status: string | null;
  type: string | null;
  jurisdiction: string | null;
  formed: string | null;
  address1: string | null;
  address2: string | null;
  city: string | null;
  region: string | null;
  postal: string | null;
  country: string | null;
  agent: string | null;
  sourceUpdated: string;
};

type Row = Record<string, string | undefined>;

/** One state's Secretary of State data, paged so a sync can resume anywhere. */
export interface Source {
  state: string;
  name: string;
  detailUrl(entityId: string): string;
  form(type: string | null): string | null;
  /** Rows after an entity ID, in entity ID order. */
  backfill(afterId: string | null, limit: number): Promise<Row[]>;
  /** Rows changed after `since` (or at `since` and after an entity ID), oldest first. */
  changes(since: string, afterId: string | null, limit: number): Promise<Row[]>;
  toEntity(row: Row): Entity | null;
}
