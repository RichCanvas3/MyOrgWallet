// What the directory knows of how an organization is made up, asked for once for each version of its profile.
import { askDirectory } from '../service/directory';

const pages = new Map();
/** Read again after a save, which changes the profile's version. */
export function structureOf(id, version = '') {
  const held = pages.get(id);
  if (held && (!version || held.version === version)) return held.reply;
  const reply = askDirectory({ action: 'structure', id });
  pages.set(id, { version, reply });
  reply.catch(() => pages.delete(id));
  return reply;
}
