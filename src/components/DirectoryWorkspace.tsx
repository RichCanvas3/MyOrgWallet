import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useFaithnetSession } from "../context/faithnetSession";
import { organizationPage } from "../directory-workspace/organization-page.js";
import { personPage } from "../directory-workspace/person-page.js";
import "../directory-workspace/salt-screens.css";
import "../directory-workspace/workspace.css";

/** One organization or person of the directory, with the assistant and the full report. The screens draw themselves into this element. */
export function DirectoryWorkspace({ organization, person }: { organization: string; person?: string }) {
  const root = useRef<HTMLDivElement>(null), navigate = useNavigate(), { account } = useFaithnetSession(), actor = account?.address ?? "";
  const go = useRef(navigate);
  go.current = navigate;
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const title = document.title, view = { actor };
    if (person) void personPage(node, organization, person, view, (to: string) => go.current(to));
    else void organizationPage(node, organization, view);
    return () => { document.title = title; node.replaceChildren(); };
  }, [organization, person, actor]);
  return (
    <div ref={root} className="directory-workspace" onClick={(e) => {
      // Links between these pages stay in the app, unless the steward asked for a new tab.
      const link = (e.target as Element).closest?.("a"), to = link?.getAttribute("href");
      if (!to?.startsWith("/admin") || link?.target || e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      e.preventDefault();
      navigate(to);
    }} />
  );
}
