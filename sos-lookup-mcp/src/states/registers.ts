// EVERY STATE'S BUSINESS REGISTER: who keeps it, its GLEIF registration authority code, the page a person searches,
// and how this server may read it.
//
//   live     the state publishes an API, open data or a search page that answers an ordinary request. Asked each time.
//   copy     the state publishes a file. Synced into D1 and answered from there (files.ts).
//   by hand  the state's search is behind a CAPTCHA or bot check, or its rules refuse automated use. This server does
//            not go around that. It looks for the registration in GLEIF and OpenCorporates (elsewhere.ts), and always
//            returns the state's own search page so a person can look.
export type Access = "live" | "copy" | "by hand";
export interface RegisterInfo {
  state: string; name: string; authority: string; office: string; page: string; access: Access;
  /** What the register answer covers, where it is less than every registered business. */
  covers?: string;
  /** Why a by-hand state is not read automatically. Observed 2026-12-16. */
  why?: string;
}

const captcha = "The state's search asks for a CAPTCHA.";
const wall = "The state's site refuses automated requests.";
const robots = "The state's site tells automated clients not to use it (robots.txt).";
const SOS = "Secretary of State";
const row = (state: string, name: string, ra: number, office: string, access: Access, page: string, note = ""): RegisterInfo =>
  ({ state, name, authority: "RA000" + ra, office, page, access, ...(note && (access === "by hand" ? { why: note } : { covers: note })) });

const list: RegisterInfo[] = [
  row("AL", "Alabama", 595, SOS, "by hand", "https://arc-sos.state.al.us/CGI/CORPNAME.MBR/INPUT", robots),
  row("AK", "Alaska", 594, "Division of Corporations, Business and Professional Licensing", "copy", "https://www.commerce.alaska.gov/cbp/main/search/entities"),
  row("AZ", "Arizona", 597, "Arizona Corporation Commission", "by hand", "https://arizonabusinesscenter.azcc.gov/entitysearch/index", captcha),
  row("AR", "Arkansas", 596, SOS, "by hand", "https://sos-corp-search.ark.org/corps", "The state's site challenges automated requests after the first few."),
  row("CA", "California", 598, SOS, "by hand", "https://bizfileonline.sos.ca.gov/search/business", "The state's site refuses automated requests, and its API is open to government agencies only."),
  row("CO", "Colorado", 599, SOS, "live", "https://www.coloradosos.gov/biz/BusinessEntityCriteriaExt.do"),
  row("CT", "Connecticut", 600, "Secretary of the State", "live", "https://service.ct.gov/business/s/onlinebusinesssearch"),
  row("DE", "Delaware", 602, "Division of Corporations", "by hand", "https://icis.corp.delaware.gov/ecorp/entitysearch/NameSearch.aspx", "The state prohibits automated tools on its search."),
  row("FL", "Florida", 603, "Division of Corporations", "copy", "https://search.sunbiz.org/Inquiry/CorporationSearch/ByName", "Every corporation, LLC and partnership, active or closed, from the state's quarterly file."),
  row("GA", "Georgia", 604, SOS, "by hand", "https://ecorp.sos.ga.gov/BusinessSearch", wall),
  row("HI", "Hawaii", 605, "Business Registration Division", "by hand", "https://hbe.dcca.hawaii.gov/", robots),
  row("ID", "Idaho", 607, SOS, "live", "https://sosbiz.idaho.gov/search/business"),
  row("IL", "Illinois", 608, SOS, "by hand", "https://apps.ilsos.gov/businessentitysearch/", wall),
  row("IN", "Indiana", 609, SOS, "by hand", "https://bsd.sos.in.gov/publicbusinesssearch", wall),
  row("IA", "Iowa", 606, SOS, "copy", "https://sos.iowa.gov/search/business/search.aspx", "Active businesses."),
  row("KS", "Kansas", 610, SOS, "by hand", "https://www.sos.ks.gov/eforms/BusinessEntity/Search.aspx", captcha),
  row("KY", "Kentucky", 611, SOS, "live", "https://sosbes.sos.ky.gov/BusSearchNProfile/Search.aspx"),
  row("LA", "Louisiana", 612, SOS, "by hand", "https://coraweb.sos.la.gov/commercialsearch/commercialsearch.aspx", captcha),
  row("ME", "Maine", 615, "Bureau of Corporations, Elections and Commissions", "by hand", "https://apps3.web.maine.gov/nei-sos-icrs/ICRS?MainPage=x", captcha),
  row("MD", "Maryland", 614, "Department of Assessments and Taxation", "by hand", "https://egov.maryland.gov/BusinessExpress/EntitySearch", robots),
  row("MA", "Massachusetts", 613, "Secretary of the Commonwealth", "by hand", "https://corp.sec.state.ma.us/corpweb/corpsearch/CorpSearch.aspx", wall),
  row("MI", "Michigan", 616, "Department of Licensing and Regulatory Affairs", "by hand", "https://mibusinessregistry.lara.state.mi.us/search/business", wall),
  row("MN", "Minnesota", 617, SOS, "by hand", "https://mblsportal.sos.mn.gov/Business/Search", robots),
  row("MS", "Mississippi", 619, SOS, "by hand", "https://corp.sos.ms.gov/corp/portal/c/page/corpBusinessIdSearch/portal.aspx", wall),
  row("MO", "Missouri", 618, SOS, "by hand", "https://bsd.sos.mo.gov/BusinessEntity/BESearch.aspx?SearchType=0", wall),
  row("MT", "Montana", 620, SOS, "by hand", "https://biz.sosmt.gov/search/business", wall),
  row("NE", "Nebraska", 623, SOS, "by hand", "https://business.nebraska.gov/", wall),
  row("NV", "Nevada", 627, SOS, "by hand", "https://esos.nv.gov/EntitySearch/OnlineEntitySearch", wall),
  row("NH", "New Hampshire", 624, SOS, "by hand", "https://quickstart.sos.nh.gov/online/BusinessInquire", wall),
  row("NJ", "New Jersey", 625, "Division of Revenue and Enterprise Services", "live", "https://www.njportal.com/DOR/BusinessNameSearch/Search/BusinessName", "Found by name only. The state does not show standing."),
  row("NM", "New Mexico", 626, SOS, "by hand", "https://enterprise.sos.nm.gov/search", captcha),
  row("NY", "New York", 628, "Department of State", "live", "https://apps.dos.ny.gov/publicInquiry/", "Active corporations."),
  row("NC", "North Carolina", 621, SOS, "by hand", "https://www.sosnc.gov/online_services/search/by_title/_Business_Registration", "The state does not permit automated searches."),
  row("ND", "North Dakota", 622, SOS, "by hand", "https://firststop.sos.nd.gov/search/business", wall),
  row("OH", "Ohio", 629, SOS, "by hand", "https://businesssearch.ohiosos.gov/", wall),
  row("OK", "Oklahoma", 630, SOS, "by hand", "https://business.sos.ok.gov/corp/corpInquiryFind.aspx", captcha),
  row("OR", "Oregon", 631, SOS, "live", "https://egov.sos.state.or.us/br/pkg_web_name_srch_inq.login", "Active businesses."),
  row("PA", "Pennsylvania", 632, "Department of State", "live", "https://file.dos.pa.gov/search/business"),
  row("RI", "Rhode Island", 633, "Department of State", "by hand", "https://business.sos.ri.gov/CorpWeb/CorpSearch/CorpSearch.aspx", captcha),
  row("SC", "South Carolina", 634, SOS, "by hand", "https://businessfilings.sc.gov/BusinessFiling/Entity/Search", captcha),
  row("SD", "South Dakota", 635, SOS, "by hand", "https://sosenterprise.sd.gov/BusinessServices/Business/FilingSearch.aspx", captcha),
  row("TN", "Tennessee", 636, SOS, "by hand", "https://tncab.tnsos.gov/business-entity-search", captcha),
  row("TX", "Texas", 637, SOS, "live", "https://comptroller.texas.gov/taxes/franchise/account-status/search", "Active franchise taxpayers."),
  row("UT", "Utah", 638, "Division of Corporations and Commercial Code", "by hand", "https://businessregistration.utah.gov/EntitySearch/OnlineEntitySearch", wall),
  row("VT", "Vermont", 640, SOS, "by hand", "https://bizfilings.vermont.gov/online/BusinessInquire", captcha),
  row("VA", "Virginia", 639, "State Corporation Commission", "live", "https://cis.scc.virginia.gov/EntitySearch/Index", "The state's late-2024 open-data files. Check current standing on the state's site."),
  row("WA", "Washington", 641, SOS, "by hand", "https://ccfs.sos.wa.gov/", captcha),
  row("WV", "West Virginia", 643, SOS, "by hand", "https://apps.wv.gov/SOS/BusinessEntitySearch/", captcha),
  row("WI", "Wisconsin", 642, "Department of Financial Institutions", "by hand", "https://apps.dfi.wi.gov/apps/corpsearch/", wall),
  row("WY", "Wyoming", 644, SOS, "by hand", "https://wyobiz.wyo.gov/Business/FilingSearch.aspx", captcha),
];
export const registers: Record<string, RegisterInfo> = Object.fromEntries(list.map((r) => [r.state, r]));
export const byAuthority: Record<string, RegisterInfo> = Object.fromEntries(list.map((r) => [r.authority, r]));

/** A business on a state's register, in one shape. No street, email or home address leaves this server from any register. */
export interface RegisterRow {
  authority: string; number: string; name: string; type: string; status: string; city: string; state: string; formed: string;
  agent: string; people: { name: string; role: string }[]; url: string;
  /** Nine digits, where the register itself prints it. */
  ein?: string;
  /** Two letters: the state it was formed in, where that is another state. */
  formedIn?: string;
  /** The business is on the register but this answer came through another directory. */
  via?: string;
}
/** A registration number as states write them: "0066359", "F1066861", "6426 L5", "P20000012345", "602 896 851". */
export const NUMBER = /^[A-Za-z0-9](?:[A-Za-z0-9 .-]{0,28}[A-Za-z0-9])?$/;
/** What to look for: a number, a name, or both when the register answers by name and the number picks the entry. */
export interface Wanted { name?: string; number?: string }
export interface Found { label: string; url: string; date?: string; rows: RegisterRow[] }

const stateCodes = new Map(Object.values(registers).flatMap((r) => [[r.state, r.state], [r.name.toUpperCase(), r.state]] as [string, string][]));
/** "DE", "Delaware", "State of Delaware" or "Washington State" as two letters. A territory or another country is null. */
export const stateCode = (v?: string | null) => {
  const t = (v ?? "").toUpperCase().replace(/[^A-Z]+/g, " ").trim().replace(/^STATE OF /, "");
  return stateCodes.get(t) ?? stateCodes.get(t.replace(/ STATE$/, "")) ?? null;
};
/** Where an out-of-state registrant was formed. Null when that is the registering state itself, or is not known. */
export const homeOf = (e: { state: string; jurisdiction: string | null }) => { const home = stateCode(e.jurisdiction); return home === e.state ? null : home; };
