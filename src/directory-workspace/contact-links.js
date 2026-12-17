import { el } from './session.js';
/** Opens the steward's own mail program. Nothing is sent from here. */
export const emailLink = contact => el('a', { href: 'mailto:' + encodeURIComponent(contact.email).replace('%40', '@'), textContent: contact.email, title: 'Write in your own mail program' });
