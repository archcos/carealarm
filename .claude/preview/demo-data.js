// Stands in for src/lib/supabase.ts: made-up people and medicines, nothing goes to the internet.
// Open /?demo=patient, /?demo=due (a medicine is due now), /?demo=caregiver, /?demo=alone (a patient whose caregiver left 10 days ago) or /?demo=out once to choose who is using the phone.
const at = (h, m = 0, day = 0) => { const d = new Date(); d.setDate(d.getDate() + day); d.setHours(h, m, 0, 0); return d.toISOString(); };
const daily = { weekdays: null, every_days: 1, start_date: null, end_date: null, skip_dates: [], audio_path: null, video_path: null, patient_id: 'rosa', created_at: at(9, 0, -30), added_by: 'Ana Reyes', updated_at: at(9, 0, -25), updated_by: null };
const medications = [
  { id: 'm1', name: 'Amlodipine', dose: '5 mg', times: ['08:00'], ...daily, audio_path: 'a' },
  { id: 'm2', name: 'Metformin', dose: '500 mg', times: ['08:00', '20:00'], ...daily, updated_by: 'Lola Rosa' },
  { id: 'm3', name: 'Vitamin D', dose: '1 tablet', times: ['12:30'], ...daily, weekdays: [1, 3, 5] },
  { id: 'm4', name: 'Atorvastatin', dose: '20 mg', times: ['21:30'], ...daily },
];
const doses = [];
for (let day = -20; day <= 0; day++) for (const m of medications) for (const t of m.times) {
  const scheduled_at = at(...t.split(':').map(Number), day);
  if (Date.parse(scheduled_at) > Date.now()) continue;
  const missed = (day === -6 && m.id === 'm2') || day === -13 || (day === 0 && m.id === 'm2' && new URLSearchParams(location.search).has('missed')); // &missed=1: one missed today
  doses.push({ patient_id: 'rosa', medication_id: m.id, scheduled_at, status: missed ? 'missed' : 'taken', acted_at: missed ? null : scheduled_at });
}
const tables = {
  medications, doses,
  profiles: { rosa: { id: 'rosa', name: 'Lola Rosa', invite_code: 'MCHI2345', edit_until: null, late_taking: 'now', alone_since: '1970-01-01T00:00:00Z' }, ana: { id: 'ana', name: 'Ana Reyes', premium_until: null } },
  settings: [{ subscriptions: true }],
  links: [
    { patient_id: 'rosa', caregiver_id: 'ana', caregiver_title: 'Daughter', patient_title: 'Mom' },
  ],
  calls: [{ id: 'c1', caregiver_id: 'ana', started_at: at(18, 5, -1), answered_at: at(18, 6, -1), ended_at: at(18, 14, -1), caregiver: { name: 'Ana Reyes' } }, { id: 'c2', caregiver_id: 'ana', started_at: at(9, 40, -3), answered_at: null, ended_at: null, caregiver: { name: 'Ana Reyes' } }],
};

const params = new URLSearchParams(location.search);
// &many=1: twelve patients, five of them missed something today
if (params.has('many')) ['Lolo Ben', 'Tita Cora', 'Nanay Fe', 'Tatay Jun', 'Lola Ising', 'Mang Tomas', 'Aling Nena', 'Lolo Pedro', 'Tita Baby', 'Lola Carmen Dela Cruz-Villanueva', 'Kuya Rey'].forEach((name, i) => {
  tables.profiles[`p${i}`] = { id: `p${i}`, name };
  tables.links.push({ patient_id: `p${i}`, caregiver_id: 'ana', patient_title: null });
  for (let n = 0; n < [0, 1, 0, 0, 3, 0, 0, 0, 1, 2, 0][i]; n++) doses.push({ patient_id: `p${i}`, medication_id: `x${n}`, scheduled_at: at(0, n + 1), status: 'missed', acted_at: null });
});
const demo = params.get('demo');
if (demo === 'alone') {
  tables.links.length = 0;
  tables.profiles.rosa.alone_since = at(9, 0, -10);
  medications.push({ id: 'm5', name: 'Losartan', dose: '50 mg', times: ['07:00'], ...daily, created_at: at(9, 0, -5), added_by: 'Lola Rosa' });
}
if (params.has('empty')) { medications.length = doses.length = 0; if (params.get('demo') === 'caregiver') tables.links.length = 0; } // add &empty=1 to see the screens before any medicine or patient is added
if (params.has('tomorrow')) { doses.length = 0; for (const m of medications) m.start_date = new Date(Date.now() + 864e5).toLocaleDateString('en-CA'); } // add &tomorrow=1: nothing to take today
if (params.has('hour')) Date.prototype.getHours = () => Number(params.get('hour')); // add &hour=6 (dawn), 12, 18 (sunset) or 21 (night) to see that sky
if (demo) {
  const put = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  for (const k of Object.keys(localStorage)) if (k !== 'look') localStorage.removeItem(k); // start clean, keep the chosen look
  const patient = demo === 'patient' || demo === 'due' || demo === 'alone';
  if (demo === 'due') { const t = new Date(Date.now() - 120000); medications[0].times.push(t.toTimeString().slice(0, 5)); }
  put('setupDone', true);
  put('role', demo === 'out' ? null : patient ? 'patient' : 'caregiver');
  put('me', demo === 'out' ? null : patient ? 'rosa' : 'ana');
  put('meds', patient ? medications : []);
  put('log', {});
  put('accounts', []);
}
const id = () => JSON.parse(localStorage.getItem('me') ?? 'null');

export const myId = async () => id() ?? undefined;
function query(table) {
  let one = false, change;
  const eq = {};
  const result = () => {
    let data = tables[table] ?? [];
    if (table === 'profiles') data = [data[eq.id]].filter(Boolean);
    if (table === 'medications' && eq.id) data = data.filter((m) => m.id === eq.id);
    if (table === 'doses' && change) { data = data.filter((d) => d.medication_id === eq.medication_id && d.scheduled_at === eq.scheduled_at); data.forEach((d) => Object.assign(d, change)); }
    if (table === 'doses' && eq.status) data = data.filter((d) => d.status === eq.status && d.scheduled_at >= eq.from);
    if (table === 'links') data = data.map((l) => ({ ...l, profiles: { ...tables.profiles[id() === 'rosa' ? 'ana' : l.patient_id], last_seen: at(new Date().getHours()) } }));
    return { data: one ? data[0] ?? null : data, error: null };
  };
  const q = new Proxy({}, { get: (_, k) => k === 'then' ? (ok, no) => Promise.resolve(result()).then(ok, no)
    : (...a) => { if (k === 'update') change = a[0]; if (k === 'eq') eq[a[0]] = a[1]; if (k === 'gte') eq.from = a[1]; if (k === 'single' || k === 'maybeSingle') one = true; return q; } });
  return q;
}
const user = () => id() && { id: id(), email: `${id()}@example.com`, is_anonymous: false };
export const supabase = {
  from: query,
  rpc: async (name) => ({ data: name !== 'handles_since' || (id() === 'rosa' && tables.links.length) ? null : id() === 'rosa' ? tables.profiles.rosa.alone_since : at(0, 0, -365), error: null }),
  functions: { invoke: async () => ({ data: null, error: null }) },
  auth: { getSession: async () => ({ data: { session: user() ? { user: user() } : null } }), getUser: async () => ({ data: { user: user() } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({}) },
  storage: { from: () => ({ createSignedUrl: async () => ({ data: null }), download: async () => ({ data: null }) }) },
};
export const guest = supabase;
