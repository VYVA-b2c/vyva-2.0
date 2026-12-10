-- Preserve Custom and existing customer subscriptions. Only the new package catalog changes.
-- Retire the obsolete Unlimited offer from new sales; existing subscriptions are untouched.
update public.subscription_plans set is_public=false,updated_at=now() where plan_id='unlimited';
insert into public.subscription_plans(plan_id,name,description,price_eur,price_gbp,billing_interval,trial_days,stripe_price_id_eur,features,is_active,is_public,sort_order)
values ('essential','Essential','60 minutes of VYVA usage per month',2499,0,'month',0,'price_1UjiY6IaJLWzMSyCpEMuuWAO',array['60 minutes per month'],true,true,10),
('plus','Plus','150 minutes of VYVA usage per month',4499,0,'month',0,'price_1UjiYFIaJLWzMSyC5KM5Aus6',array['150 minutes per month'],true,true,20),
('premium','Premium','300 minutes of VYVA usage per month',7999,0,'month',0,'price_1UjiYPIaJLWzMSyC596pLE9G',array['300 minutes per month'],true,true,30)
on conflict(plan_id) do update set name=excluded.name,description=excluded.description,price_eur=excluded.price_eur,trial_days=0,billing_interval='month',stripe_price_id_eur=excluded.stripe_price_id_eur,features=excluded.features,sort_order=excluded.sort_order,updated_at=now();
insert into public.tier_entitlements(tier,display_name,description,voice_assistant,medication_tracking,symptom_check,concierge,caregiver_dashboard,custom_features,is_active)
select p.plan_id,p.name,p.description,true,true,true,true,true,jsonb_build_object('monthly_minutes',case p.plan_id when 'essential' then 60 when 'plus' then 150 else 300 end),true
from public.subscription_plans p where p.plan_id in ('essential','plus','premium')
on conflict(tier) do update set voice_assistant=true,medication_tracking=true,symptom_check=true,concierge=true,caregiver_dashboard=true,custom_features=public.tier_entitlements.custom_features || excluded.custom_features,updated_at=now();
