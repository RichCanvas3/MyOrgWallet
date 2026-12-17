import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../../src/assistant/env.js';
import { officialRecord as lookup } from '../../src/assistant/organization-registry.js';
import { mcps } from './mcps.js';

const env = { SOS_LOOKUP_MCP_URL: 'https://registry.example/mcp' } as unknown as Env;
// `outside` answers the SOS Lookup MCP's organization.resolve, then the state's open data that its public-source tool reads.
const officialRecord = (e: Env, registration: Parameters<typeof lookup>[1], outside: typeof fetch, calls: string[] = []) =>
  lookup(e, registration, mcps(outside, { lookup: e.SOS_LOOKUP_MCP_URL }, calls));
const registration = { authority: 'RA000599', number: '20201234567' };
const ref = 'RA000599:20201234567';
const mcp = {
  ref, legalName: 'Example Learning Circle', legalStatus: { status: 'Good Standing' },
  entityType: 'nonprofit corporation', formed: '2020-03-12', registeredAgent: 'A. Agent',
  registrations: [{ kind: 'business', authority: registration.authority, localId: registration.number,
    legalName: 'Example Learning Circle' }],
  principalAddress: '42 Private Avenue, Colorado Springs, CO 80909, US',
  evidence: [{ url: 'https://untrusted.example/' }], website: 'https://untrusted.example/',
};
const direct = {
  entityid: registration.number, entityname: mcp.legalName, entitytype: 'DNC', entityformdate: '2020-03-12T00:00:00.000',
  entitystatus: 'Good Standing', principalcity: 'Colorado Springs', principalstate: 'CO', agentfirstname: 'A.',
  agentlastname: 'Agent', agentaddress1: '42 Private Avenue', principalzipcode: '80909',
};

describe('Colorado legal identity by registration', () => {
  it('sends only the public reference and projects the exact match with a scoped state citation', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ result: { structuredContent: mcp } }));
    const seed = { ...registration, notes: 'Private notes', email: 'staff@private.example' };
    const found = await officialRecord(env, seed, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe(env.SOS_LOOKUP_MCP_URL);
    expect(init).toMatchObject({ method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json' } });
    expect(JSON.parse(String(init?.body))).toEqual({ id: 1, jsonrpc: '2.0', method: 'tools/call',
      params: { name: 'organization.resolve', arguments: { ref } } });
    expect(found).toEqual({ name: mcp.legalName, number: registration.number, city: 'Colorado Springs', state: 'CO',
      status: 'Good Standing', formed: mcp.formed, structure: mcp.entityType, agent: 'A. Agent',
      via: 'organization.resolve', source: { label: 'Colorado Secretary of State',
        url: expect.stringContaining('https://data.colorado.gov/resource/4ykn-tg5h.json?entityid=' + registration.number),
        observedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) } });
    expect(JSON.stringify(found)).not.toMatch(/private|untrusted|80909|address|zip/i);
  });

  it('uses one bounded state lookup on a slow, refused, mismatched or unavailable connector', async () => {
    for (const response of [
      new Response(null, { status: 429 }),
      new Response(null, { status: 302, headers: { location: 'https://untrusted.example/' } }),
      Response.json({ result: { isError: true, structuredContent: mcp } }),
      Response.json({ result: { structuredContent: { ...mcp, ref: 'RA000599:11111111111' } } }),
      Response.json({ result: { structuredContent: { ...mcp, registrations: [{ ...mcp.registrations[0], localId: '11111111111' }] } } }),
      Response.json({ result: { structuredContent: { ...mcp, legalName: '<script>' } } }),
      new Response('bad json'), null,
    ]) {
      const fetcher = vi.fn<typeof fetch>();
      if (response) fetcher.mockResolvedValueOnce(response);
      else fetcher.mockRejectedValueOnce(new Error('timeout'));
      fetcher.mockResolvedValueOnce(Response.json([direct]));
      const calls: string[] = [];
      const found = await officialRecord(env, registration, fetcher, calls);
      // Both reads are tool calls to the one server. Its public-source tool makes the state request.
      expect(calls).toEqual(['SOS Lookup MCP organization.resolve', 'SOS Lookup MCP organization.readPublicSource']);
      expect(fetcher).toHaveBeenCalledTimes(2);
      const [url, init] = fetcher.mock.calls[1];
      const state = new URL(String(url));
      expect(state.origin + state.pathname).toBe('https://data.colorado.gov/resource/4ykn-tg5h.json');
      expect(state.searchParams.get('$where')).toBe("entityid='" + registration.number + "'");
      expect(found?.source.url).toContain('entityid=' + registration.number);
      expect(init).toMatchObject({ redirect: 'manual', signal: expect.any(AbortSignal) });
      expect(found).toMatchObject({ name: direct.entityname, number: registration.number, city: direct.principalcity,
        state: direct.principalstate, status: direct.entitystatus, structure: 'DNC', formed: mcp.formed,
        agent: 'A. Agent', via: 'Colorado Open Data' });
      expect(JSON.stringify(found)).not.toMatch(/private|80909|address|zip/i);
    }
  });

  it('rejects unsupported identifiers locally and never substitutes namesakes or ambiguous records', async () => {
    const f = vi.fn<typeof fetch>();
    for (const invalid of [{ ...registration, authority: 'RA000600' }, { ...registration, number: '123' },
      { ...registration, number: registration.number + '&private=1' }]) {
      expect(await officialRecord(env, invalid, f)).toBeNull();
    }
    expect(f).not.toHaveBeenCalled();
    for (const rows of [[], [direct, direct], [{ ...direct, entityid: '20201111111' }], [{}], null]) {
      f.mockResolvedValueOnce(Response.json({ error: { code: -32000 } })).mockResolvedValueOnce(Response.json(rows));
      expect(await officialRecord(env, registration, f)).toBeNull();
    }
  });
});
