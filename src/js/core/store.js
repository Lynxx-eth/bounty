/* Device-local storage for the pilot preview: drafts, saved bounties, claims,
   submissions and payment references. Nothing here leaves the browser. */
const KEY = 'bnty-store-v1';
const empty = () => ({ saved: [], drafts: [], claims: [], submissions: [], payments: [] });
let mem = empty();

function read() {
  try { const raw = localStorage.getItem(KEY); mem = raw ? { ...empty(), ...JSON.parse(raw) } : empty(); } catch (e) { /* keep memory copy */ }
  return mem;
}
function write() { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) { /* storage blocked: memory only */ } }

export const store = {
  all() { return read(); },
  isSaved(id) { return read().saved.includes(id); },
  toggleSaved(id) { read(); mem.saved = mem.saved.includes(id) ? mem.saved.filter((x) => x !== id) : [...mem.saved, id]; write(); return mem.saved.includes(id); },
  add(list, item) { read(); const rec = { id: `${list.slice(0, 3)}-${Date.now().toString(36)}`, createdAt: new Date().toISOString(), ...item }; mem[list] = [rec, ...mem[list]]; write(); return rec; },
  update(list, id, patch) { read(); mem[list] = mem[list].map((r) => (r.id === id ? { ...r, ...patch } : r)); write(); },
  remove(list, id) { read(); mem[list] = mem[list].filter((r) => r.id !== id && r !== id); write(); },
};
