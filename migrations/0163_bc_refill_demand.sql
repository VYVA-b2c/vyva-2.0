create table if not exists bc_editorial.refill_demand (
 activity text not null, lang text not null, lvl int not null check(lvl between 1 and 5),
 stock int not null check(stock>=0), remaining int not null check(remaining between 0 and 99),
 requested_at timestamptz not null default now(), primary key(activity,lang,lvl)
);
revoke all on bc_editorial.refill_demand from public, anon, authenticated;
