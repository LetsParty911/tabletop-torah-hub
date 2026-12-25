-- Run in the LOVABLE CLOUD database (not the analytics project). Read-only.
-- Whole New York days only: this table has no time of day.
select day, route, request_class, outcome, sum(requests) as requests
from public.pdf_direct_route_daily
where day in (date '2026-12-17', date '2026-12-24')
group by 1,2,3,4 order by 1,2,3,4;
