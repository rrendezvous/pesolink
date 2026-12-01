// End-to-end checks: filled NSRP Form 1 PDF download (routes/nsrpPdf.js, services/nsrpPdf.js).
// Run against a freshly reset demo/test database (npm run test:e2e does this).
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const backendDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
require('dotenv').config({ path: path.join(backendDir, '.env') });
const mysql = require('mysql2/promise');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

const BASE = process.env.BASE || 'http://localhost:8001/api';
const ORIGIN = BASE.replace(/\/api$/, '');
const DB_NAME = process.env.DEMO_DB || 'peso_link_demo';
if (DB_NAME === 'peso_link_misor') {
  console.error('Refusing to run on the real database (peso_link_misor).');
  process.exit(1);
}
let pass = 0;
let fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  PASS ${name}`); } else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}
async function call(method, p, token, body) {
  const r = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await r.json(); } catch {}
  return { status: r.status, data };
}
async function download(url) {
  const r = await fetch(ORIGIN + url);
  return { status: r.status, type: r.headers.get('content-type') || '', disposition: r.headers.get('content-disposition') || '',
    cache: r.headers.get('cache-control') || '', body: Buffer.from(await r.arrayBuffer()) };
}
const login = async (email, password, role) => (await call('POST', '/auth/login', null, { email, password, role })).data.token;

const conn = await mysql.createConnection({
  host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', database: DB_NAME,
});
const seeker = async (email) => (await conn.query(
  'SELECT js.id, js.user_id, js.last_name FROM job_seekers js JOIN users u ON u.id = js.user_id WHERE u.email = ?', [email]))[0][0];

const original = fs.readFileSync(path.join(backendDir, 'assets', 'nsrp-form-1-january-2017.pdf'));
const downloadKey = crypto.createHmac('sha256', String(process.env.JWT_SECRET)).update('nsrp-pdf-download').digest();

// The appended part of the file: every object listed in the new cross-reference table starts at its offset.
function xrefOk(pdf) {
  const tail = pdf.subarray(original.length).toString('latin1');
  const xref = tail.slice(tail.lastIndexOf('\nxref\n') + 1); // not the "xref" inside "startxref"
  const lines = xref.split('\n');
  let ok = true; let count = 0;
  for (let i = 1; i < lines.length && !lines[i].startsWith('trailer');) {
    const [first, n] = lines[i].split(' ').map(Number); i++;
    for (let k = 0; k < n; k++, i++) {
      const offset = Number(lines[i].slice(0, 10));
      if (!pdf.subarray(offset, offset + 20).toString('latin1').startsWith(`${first + k} 0 obj`)) ok = false;
      count++;
    }
  }
  const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(tail)?.[1]);
  return ok && count === 7 && pdf.subarray(start, start + 4).toString('latin1') === 'xref';
}

console.log('\n=== NSRP Form 1 PDF download ===');
const maria = await seeker('maria.santos@example.com');
const pedro = await seeker('pedro.reyes@example.com');
const mariaT = await login('maria.santos@example.com', 'Test@123', 'job_seeker');
const pedroT = await login('pedro.reyes@example.com', 'Test@123', 'job_seeker');
const adminT = await login('admin@peso.gov.ph', 'Admin@123', 'admin');
const empT = await login('hr@techcorp.ph', 'Test@123', 'employer');

// 1. Job seeker: own form
const link = await call('POST', '/nsrp-pdf/link', mariaT);
check('job seeker gets a download link', link.status === 200 && /^\/api\/nsrp-pdf\/file\/[\w-]+\.[\w-]+\.[\w-]+$/.test(link.data?.url || ''), JSON.stringify(link));
check('link expires in 2 minutes', link.data?.expires_in === 120);
const file = await download(link.data.url);
check('PDF downloads (200, application/pdf)', file.status === 200 && file.type.startsWith('application/pdf'), `${file.status} ${file.type}`);
check('file name has the surname and first name', /attachment; filename="NSRP-Form-1-SANTOS-MARIA[A-Z-]*\.pdf"/.test(file.disposition), file.disposition);
check('not cached', /no-store/.test(file.cache));
check('the official form file is kept byte for byte', file.body.length > original.length && file.body.subarray(0, original.length).equals(original));
check('answers are added after the original file (incremental update)', xrefOk(file.body));
check("the job seeker's surname is written on the form", file.body.subarray(original.length).toString('latin1').includes(`(${maria.last_name})`), maria.last_name);
check('the same link works again within 2 minutes', (await download(link.data.url)).status === 200);

// 2. PESO Admin: any job seeker
const adminLink = await call('POST', `/nsrp-pdf/link/${pedro.id}`, adminT);
check('PESO Admin gets a link for a job seeker', adminLink.status === 200);
const adminFile = await download(adminLink.data.url);
check("PESO Admin downloads the job seeker's form", adminFile.status === 200 && /NSRP-Form-1-REYES-PEDRO/.test(adminFile.disposition), adminFile.disposition);
check('PESO Admin: unknown job seeker -> 404', (await call('POST', '/nsrp-pdf/link/999999', adminT)).status === 404);
check('PESO Admin: invalid id -> 400', (await call('POST', '/nsrp-pdf/link/abc', adminT)).status === 400);

// 3. Who may not ask
check('no login -> 401', (await call('POST', '/nsrp-pdf/link')).status === 401);
check('employer cannot get own-form link -> 403', (await call('POST', '/nsrp-pdf/link', empT)).status === 403);
check("employer cannot get a job seeker's form -> 403", (await call('POST', `/nsrp-pdf/link/${maria.id}`, empT)).status === 403);
check("job seeker cannot use the admin link for another job seeker -> 403", (await call('POST', `/nsrp-pdf/link/${pedro.id}`, mariaT)).status === 403);
check('PESO Admin has no own-form link -> 403', (await call('POST', '/nsrp-pdf/link', adminT)).status === 403);

// 4. Bad or misused codes
const sign = (payload, opts = {}, key = downloadKey) => jwt.sign(payload, key, { audience: 'nsrp-pdf', expiresIn: 120, ...opts });
check('made-up code -> 401', (await download('/api/nsrp-pdf/file/not-a-code')).status === 401);
check('a login token is not a download code -> 401', (await download(`/api/nsrp-pdf/file/${mariaT}`)).status === 401);
const code = link.data.url.split('/').pop();
check('a download code is not a login token -> 401', (await call('GET', '/job-seeker/profile', code)).status === 401);
check('expired code -> 401', (await download(`/api/nsrp-pdf/file/${sign({ by: maria.user_id, role: 'job_seeker', js: maria.id }, { expiresIn: -10 })}`)).status === 401);
check('code signed with the login key -> 401',
  (await download(`/api/nsrp-pdf/file/${sign({ by: maria.user_id, role: 'job_seeker', js: maria.id }, {}, process.env.JWT_SECRET)}`)).status === 401);
check('code without the download audience -> 401',
  (await download(`/api/nsrp-pdf/file/${jwt.sign({ by: maria.user_id, role: 'job_seeker', js: maria.id }, downloadKey, { expiresIn: 120 })}`)).status === 401);
check("a job seeker's code for someone else's form -> 403",
  (await download(`/api/nsrp-pdf/file/${sign({ by: maria.user_id, role: 'job_seeker', js: pedro.id })}`)).status === 403);
check('a code whose role does not match the account -> 403',
  (await download(`/api/nsrp-pdf/file/${sign({ by: maria.user_id, role: 'admin', js: pedro.id })}`)).status === 403);

// 5. Account deactivated after the link was made
const pedroLink = await call('POST', '/nsrp-pdf/link', pedroT);
check('Pedro gets a link', pedroLink.status === 200);
check('admin deactivates Pedro', (await call('PUT', `/admin/job-seekers/${pedro.id}/deactivate`, adminT)).status === 200);
const blocked = await download(pedroLink.data.url);
check("deactivated job seeker's link stops working -> 403", blocked.status === 403 && blocked.type.startsWith('text/plain'), `${blocked.status} ${blocked.type}`);
check('PESO Admin can still download the deactivated job seeker\'s form',
  (await download((await call('POST', `/nsrp-pdf/link/${pedro.id}`, adminT)).data.url)).status === 200);

// 6. A new job seeker with no NSRP answers yet still gets the blank form with what is saved
const email = `pdf.new.${Date.now()}@example.com`;
const reg = await call('POST', '/auth/register', null, { email, password: 'Test@123', role: 'job_seeker', profile: { first_name: 'Nora', last_name: 'Dela Cruz' } });
const newT = reg.data?.token || await login(email, 'Test@123', 'job_seeker');
const newFile = await download((await call('POST', '/nsrp-pdf/link', newT)).data?.url || '/api/nsrp-pdf/file/x');
check('new job seeker downloads a form (200)', newFile.status === 200 && /NSRP-Form-1-DELA-CRUZ-NORA/.test(newFile.disposition), `${newFile.status} ${newFile.disposition}`);
check('new job seeker form is a valid incremental update', xrefOk(newFile.body));

await conn.end();
console.log(`\nNSRP PDF: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
