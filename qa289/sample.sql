begin;
create table public.settings (id int primary key,parsha_override text, updated_at timestamptz default now(),announcement_enabled boolean default false,announcement_text text,announcement_link_url text,announcement_link_label text,progress_fill_step int,progress_eta timestamptz);
insert into settings(id,parsha_override) values(1,'Vayigash');
create table public.publications(id uuid primary key, name text,publisher text default 'Sample',sort_order int,active boolean default true,default_description text,default_audience text,default_format_type text);
insert into publications(id,name,sort_order) values
('0fa3db5f-c153-4311-a007-415c3c022143','Parsha Questions & Answers',0),
('88719788-42fb-4e0b-a34b-3ea1868e750d','Stories for the Shabbos Table',1),
('86d9b1b2-cebf-42e5-b623-dfc1b5c5b411','In the Margins',2),
('81b9fadd-3f96-43a2-b21d-6619567e8b1b','Parsha Pearls from the Ramban',3),
('a247e4ef-b79f-4967-b2a8-8000c8278ecb','Insights from the Chizkuni',4),
('40e5fe38-3ca5-4f29-8d97-6542b3bd7899','Treasures from the Medrash',5),
('805a1953-841e-4e12-a9fd-cc17a7ad3200','Questions Beneath the Surface',6),
('19ad2855-de08-47b2-a327-c3191a6e67b9','The Illustrated Parsha',7),
('acb756a2-fceb-4380-a678-40853c58340d','Parsha Puzzles',8),
('984e27e3-f0a7-4379-a8d5-c078879349f0','Sample independent reading',9);
create table public.pdfs(id uuid primary key default gen_random_uuid(),title text,subtitle text,file_path text,parsha_key text,jewish_year int,created_at timestamptz default now(),summary_quick text,content_type text,summary_audio_path text,primary_category text,tags text[],publication text,description text,audience text,format_type text,page_count int,badge text,featured_slot text,publication_id uuid,published boolean default true);
insert into pdfs(title,publication,publication_id,file_path,parsha_key,jewish_year,description,audience,page_count,content_type)
select name,name,id,'synthetic.pdf','Mikeitz',5787,'Read about the Parsha for Shabbat Miketz.',(array['Children','Families','Adults'])[sort_order%3+1],sort_order+1,'Stories' from publications;
insert into pdfs(title,parsha_key,jewish_year,file_path,audience,created_at) values('Archive sample only','Vayeishev',5787,'synthetic.pdf','Families',now()-interval '8 days');
create table checklist_sources(title text,publication_id uuid,active boolean,sort_order int);
insert into checklist_sources select name,id,true,sort_order from publications;
create table weekly_skips(parsha_key text,title_key text,jewish_year int);
create table subscribers(id uuid,active boolean);
do $$ declare t text; begin foreach t in array array['settings','publications','pdfs','checklist_sources','weekly_skips','subscribers'] loop
execute format('alter table public.%I enable row level security',t);
execute format('revoke all on public.%I from anon, authenticated',t);
execute format('grant select on public.%I to service_role',t);
end loop; end $$;
update public.site_maintenance set enabled=false where id=1;
notify pgrst,'reload schema';
commit;
