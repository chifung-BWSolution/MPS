select coalesce(w.domain_url, '') as domain,
       f.name as form_name,
       f.department,
       l.slug,
       h.host as public_host
from public.inquiry_form_links l
join public.inquiry_forms f on f.id = l.form_id
left join public.webandsystem_list w on w.id = l.website_id
left join public.inquiry_public_hosts h on h.department = f.department
order by 1, 2;
