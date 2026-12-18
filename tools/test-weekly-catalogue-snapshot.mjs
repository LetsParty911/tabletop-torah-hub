const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.pdfs (id uuid primary key, title text, subtitle text, file_path text,
 parsha_key text, jewish_year int, created_at timestamptz DEFAULT now(), summary_quick text,
 content_type text, summary_audio_path text, primary_category text, tags text[], publication text,
 description text, audience text, format_type text, page_count int, badge text, featured_slot text,
 publication_id uuid, published boolean, article_text text);
INSERT INTO public.pdfs(id,title,parsha_key,jewish_year,published) VALUES
 ('00000000-0000-0000-0000-000000000001','A','Vayigash',5787,true),
 ('00000000-0000-0000-0000-000000000002','B','Vayigash',5787,false);
`);
await db.exec(readFileSync(process.argv[2],'utf8'));
const snapshot = async () => (await db.query('SELECT title, parsha_key, jewish_year FROM public.weekly_catalogue_snapshot ORDER BY id')).rows;
assert.deepEqual(await snapshot(), [{title:'A',parsha_key:'Vayigash',jewish_year:5787}]);
console.log('PASS: backfill includes only published rows');
await db.exec("UPDATE public.pdfs SET published=true WHERE title='B'");
assert.equal((await snapshot()).length,2); console.log('PASS: publish addition mirrored');
await db.exec("UPDATE public.pdfs SET published=false WHERE title='A'");
assert.deepEqual(await snapshot(), [{title:'B',parsha_key:'Vayigash',jewish_year:5787}]);
console.log('PASS: withdrawal removed atomically');
await db.exec("UPDATE public.pdfs SET title='C',parsha_key='Vayechi',jewish_year=5788 WHERE title='B'");
assert.deepEqual(await snapshot(), [{title:'C',parsha_key:'Vayechi',jewish_year:5788}]);
console.log('PASS: metadata and edition identity updated');
await db.exec("BEGIN; UPDATE public.pdfs SET published=false WHERE title='C';");
assert.equal((await snapshot()).length,0);
await db.exec("ROLLBACK"); assert.equal((await snapshot()).length,1);
console.log('PASS: rollback preserves corresponding published state');
for (const role of ['anon','authenticated']) {
 await db.exec('SET ROLE '+role);
 await assert.rejects(db.query('SELECT * FROM public.weekly_catalogue_snapshot'), /permission denied/);
 await db.exec('RESET ROLE');
}
await db.exec('SET ROLE service_role');
assert.equal((await snapshot()).length,0); // PGlite role is not BYPASSRLS yet
await db.exec('RESET ROLE; ALTER ROLE service_role BYPASSRLS; SET ROLE service_role;');
assert.equal((await snapshot()).length,1);
await assert.rejects(db.exec('DELETE FROM public.weekly_catalogue_snapshot'), /permission denied/);
await db.exec('RESET ROLE');
console.log('PASS: no public/authenticated read, service-only read');
await db.exec("DELETE FROM public.pdfs WHERE title='C'"); assert.equal((await snapshot()).length,0);
await db.exec("UPDATE public.pdfs SET published=true WHERE title='A'; TRUNCATE public.pdfs;");
assert.equal((await snapshot()).length,0);
console.log('PASS: delete and truncate synchronized');
await db.close();
