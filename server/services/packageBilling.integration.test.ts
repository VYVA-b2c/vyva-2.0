/* eslint-disable @typescript-eslint/no-explicit-any -- Stripe and PostgreSQL test doubles intentionally model partial provider payloads */
import { beforeAll, beforeEach, afterAll, describe, expect, it, vi } from "vitest";
import {paidOwner,stillPaid,bindPaid} from "../lib/medPaid.mjs";
import Stripe from "stripe";
import express from "express";
import request from "supertest";
import { readFileSync } from "node:fs";

const mocks=vi.hoisted(()=>({stripe:null as any,context:vi.fn()}));
vi.mock("../db.js",async()=>{
  const {Pool}=await import("pg");
  return {pool:new Pool({connectionString:process.env.PACKAGE_TEST_DATABASE_URL}),db:{}};
});
vi.mock("../lib/profileAccess.js",()=>({getActiveProfileContext:mocks.context}));
vi.mock("./packageBilling.js",async original=>{
  const actual=await original<typeof import("./packageBilling.js")>();
  return {...actual,packageStripe:()=>mocks.stripe};
});
import { createPackageCheckout, reconcilePackageSubscription, reconcilePackageCheckout, packageAllowance,configurePackageWebhook,packageWebhookSecret,testPackageCheckouts } from "./packageBilling.js";
import { packageBillingRouter,packageBillingWebhook } from "../routes/packageBilling.js";
import { PACKAGE_PLANS } from "../lib/packagePlans.js";
import {pool} from "../db.js";

// Run only inside the existing, isolated package test database. Replay the
// checked-in migration chain before creating the legacy billing fixtures.
async function checkPackageBootstrap() {
  const client = await pool.connect();
  const baseline = readFileSync("supabase/migrations/20261125190120_preview_package_schema_baseline.sql", "utf8");
  try {
    await client.query("begin");
    await client.query(baseline);
    await client.query(readFileSync("supabase/migrations/20261206210107_vyva_package_account_allowances.sql", "utf8"));
    await client.query(readFileSync("supabase/migrations/20261206210948_vyva_package_catalog.sql", "utf8"));
    const { rows } = await client.query(`
      select relname, relrowsecurity,
        has_table_privilege('anon', oid, 'SELECT,INSERT,UPDATE,DELETE') or
        has_table_privilege('authenticated', oid, 'SELECT,INSERT,UPDATE,DELETE') as exposed
      from pg_class where relnamespace = 'public'::regnamespace
        and relname in ('profiles', 'subscription_plans', 'tier_entitlements',
                        'vyva_package_checkouts', 'vyva_package_periods', 'vyva_package_webhook_config')
    `);
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      expect(row.relrowsecurity).toBe(true);
      expect(row.exposed).toBe(false);
    }
    const catalogue = await client.query(`
      select plan_id from public.subscription_plans join public.tier_entitlements
        on tier = plan_id order by plan_id
    `);
    expect(catalogue.rows.map(row => row.plan_id)).toEqual(["essential", "plus", "premium"]);
    await client.query("insert into public.profiles(id, full_name) values ('fixture', 'Test profile')");
    await client.query(baseline);
    const profile = await client.query("select full_name, role from public.profiles where id = 'fixture'");
    expect(profile.rows).toEqual([{full_name: "Test profile", role: "user"}]);
    const links = await client.query(`
      select conrelid::regclass::text as child from pg_constraint
      where contype = 'f' and confrelid = 'public.profiles'::regclass order by child
    `);
    expect(links.rows.map(row => row.child)).toEqual(["vyva_package_checkouts", "vyva_package_periods"]);
  } finally {
    try { await client.query("rollback"); } finally { client.release(); }
  }
}

// Explicit opt-in; this suite never uses production credentials or a remote database.
const enabled=!!process.env.PACKAGE_TEST_DATABASE_URL;
describe.runIf(enabled)("account-bound package billing (isolated PostgreSQL + simulated Stripe)",()=>{
  let sub:any,session:any,provider:any;
  const secret="whsec_local_fixture_only";
  beforeAll(async()=>{
    const url=new URL(process.env.PACKAGE_TEST_DATABASE_URL!);
    if (
      url.hostname !== "127.0.0.1" ||
      url.pathname !== "/vyva_package_test" ||
      url.search ||
      !["postgres:", "postgresql:"].includes(url.protocol)
    ) {
      throw new Error("Requires dedicated local package test database");
    }
    await pool.query(`drop schema public cascade; create schema public;
      do $$ begin if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if; if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if; end $$;
    `);
    await checkPackageBootstrap();
    await pool.query(`
      create table users(id text primary key,active_profile_id text);
      create table profile_memberships(user_id text,profile_id text,role text,status text);
      insert into users values('account-a','profile-a');
      insert into profile_memberships values('account-a','profile-a','elder','active');
      create table profiles(id text primary key,account_status text default 'enabled',disabled_at timestamptz,whatsapp_number text,phone_number text default '+34600000000',full_name text,stripe_customer_id text,stripe_subscription_id text,subscription_tier text default 'free',subscription_status text default 'active',trial_ends_at timestamptz,updated_at timestamptz);
      create table subscription_plans(plan_id text primary key,name text,description text,price_eur integer,price_gbp integer,billing_interval text,trial_days integer,stripe_price_id_eur text,features text[],is_active boolean,is_public boolean,sort_order integer,updated_at timestamptz);
      create table tier_entitlements(tier text primary key,display_name text,description text,voice_assistant boolean,medication_tracking boolean,symptom_check boolean,concierge boolean,caregiver_dashboard boolean,custom_features jsonb,is_active boolean,updated_at timestamptz);`);
    await pool.query(readFileSync("supabase/migrations/20261206210107_vyva_package_account_allowances.sql","utf8"));
    await pool.query(readFileSync("supabase/migrations/20261206210948_vyva_package_catalog.sql","utf8"));
  });
  afterAll(async()=>{await pool.end();});
  beforeEach(async()=>{
    await pool.query("truncate vyva_package_webhook_config,vyva_package_periods,vyva_package_checkouts,profiles cascade");
    await pool.query("insert into profiles(id,full_name) values ('profile-a','Test A'),('profile-b','Test B')");
    const start=Math.floor(Date.now()/1000)-60,end=start+2592000;
    sub={id:"sub_fixture",livemode:true,metadata:{vyva_package_checkout:"11111111-1111-4111-8111-111111111111"},customer:"cus_fixture",status:"active",items:{data:[{price:{id:PACKAGE_PLANS.plus.priceId},quantity:1,current_period_start:start,current_period_end:end}]},latest_invoice:{id:"in_fixture",status:"paid",lines:{data:[{period:{start,end}}]}}};
    session={id:"cs_live_fixture",livemode:true,status:"complete",mode:"subscription",client_reference_id:sub.metadata.vyva_package_checkout,customer:sub.customer,subscription:sub.id,payment_status:"paid",url:"https://checkout.stripe.com/c/pay/cs_live_fixture"};
    provider={accounts:{retrieve:vi.fn(async()=>({id:"acct_1Pco49IaJLWzMSyC"}))},prices:{retrieve:vi.fn(async(id:string)=>{const plan=Object.values(PACKAGE_PLANS).find(p=>p.priceId===id)!;return {id,active:true,livemode:true,currency:"eur",unit_amount:plan.cents,recurring:{interval:"month",interval_count:1}};})},subscriptions:{retrieve:vi.fn(async()=>structuredClone(sub))},checkout:{sessions:{retrieve:vi.fn(async()=>structuredClone(session)),create:vi.fn(async(params:any)=>({...session,status:"open",client_reference_id:params.client_reference_id,subscription:null}))}},webhooks:new Stripe("sk_test_local_fixture_only").webhooks};
    mocks.stripe=provider;
    mocks.context.mockResolvedValue({profileId:"profile-a",role:"elder",needsProfileSetup:false,needsProfileSelection:false});
    process.env.STRIPE_PACKAGE_WEBHOOK_SECRET=secret;
    process.env.STRIPE_SECRET_KEY="sk_test_local_encryption_fixture";
    await pool.query("insert into vyva_package_checkouts(id,account_id,profile_id,plan_id,session_id,expires_at) values($1,'account-a','profile-a','plus',$2,now()+interval '30 minutes')",[sub.metadata.vyva_package_checkout,session.id]);
  });
  it.each(Object.entries(PACKAGE_PLANS))("grants %s only to the bound profile",async(planId,plan)=>{
    sub.items.data[0].price.id=plan.priceId;
    await reconcilePackageSubscription(sub.id,provider);
    expect(await packageAllowance("profile-a")).toMatchObject({plan_id:planId,allowance_minutes:plan.minutes});
    expect(await packageAllowance("profile-b")).toBeNull();
    expect((await pool.query("select subscription_tier from profiles where id='profile-a'")).rows[0].subscription_tier).toBe(planId);
  });
  it.each(Object.entries(PACKAGE_PLANS))("binds Med Manager only after paid %s conversion and revokes on cancellation",async(planId,plan)=>{
    const owner=()=>paidOwner(pool,"account-a","profile-a");
    expect(await owner()).toBeNull();
    sub.items.data[0].price.id=plan.priceId;
    await pool.query("update vyva_package_checkouts set plan_id=$1",[planId]);
    await reconcilePackageSubscription(sub.id,provider);
    const current=await owner();
    expect(current).toMatchObject({subscription:sub.id,phone:"+34600000000"});
    const key="d".repeat(64), bound=bindPaid(key,current,{});
    expect(await stillPaid(pool,key,current.phone,bound)).toBe(true);
    expect(await stillPaid(pool,key,"+34600000001",bound)).toBe(false);
    sub.status="canceled";
    await reconcilePackageSubscription(sub.id,provider);
    expect(await stillPaid(pool,key,current.phone,bound)).toBe(false);
  });
  it("retries/concurrent deliveries grant the same period once",async()=>{
    await Promise.all(Array.from({length:5},()=>reconcilePackageSubscription(sub.id,provider)));
    expect((await pool.query("select count(*)::int as n,sum(allowance_minutes)::int as minutes from vyva_package_periods")).rows[0]).toEqual({n:1,minutes:150});
  });
  it("a paid renewal grants a new period without carrying old minutes forward",async()=>{
    await reconcilePackageSubscription(sub.id,provider);
    const old=sub.items.data[0].current_period_start;
    sub.items.data[0].current_period_start=old+100;
    sub.items.data[0].current_period_end+=100;
    sub.latest_invoice={id:"in_renewal",status:"paid",lines:{data:[{period:{start:old+100,end:sub.items.data[0].current_period_end}}]}};
    await reconcilePackageSubscription(sub.id,provider);
    expect((await pool.query("select count(*)::int as n from vyva_package_periods")).rows[0].n).toBe(2);
    expect((await packageAllowance("profile-a"))!.allowance_minutes).toBe(150);
  });
  it.each(["incomplete","past_due","unpaid","canceled"])("does not activate %s subscriptions",async status=>{
    sub.status=status;expect(await reconcilePackageSubscription(sub.id,provider)).toBe(false);
    expect(await packageAllowance("profile-a")).toBeNull();
  });
  it("does not grant access for unpaid invoices or unpaid checkout",async()=>{
    sub.latest_invoice.status="open";expect(await reconcilePackageSubscription(sub.id,provider)).toBe(false);
    sub.latest_invoice.status="paid";session.payment_status="unpaid";expect(await reconcilePackageSubscription(sub.id,provider)).toBe(false);
    expect((await pool.query("select count(*)::int as n from vyva_package_periods")).rows[0].n).toBe(0);
  });
  it("cancellation revokes allowance and delayed notifications cannot revive it",async()=>{
    await reconcilePackageSubscription(sub.id,provider);sub.status="canceled";
    await reconcilePackageSubscription(sub.id,provider);await reconcilePackageSubscription(sub.id,provider);
    expect(await packageAllowance("profile-a")).toBeNull();
  });
  it("rejects checkout account substitution",async()=>{
    await expect(reconcilePackageCheckout("account-b",session.id,provider)).rejects.toThrow("does not belong");
    session.client_reference_id="tampered";
    await expect(reconcilePackageSubscription(sub.id,provider)).rejects.toThrow("binding mismatch");
  });
  it("rejects unknown prices, test-mode subscriptions and wrong merchant",async()=>{
    sub.items.data[0].price.id="price_other";await expect(reconcilePackageSubscription(sub.id,provider)).rejects.toThrow("Unrecognised");
    sub.livemode=false;await expect(reconcilePackageSubscription(sub.id,provider)).rejects.toThrow("Test subscription");
    provider.accounts.retrieve.mockResolvedValue({id:"acct_other"});await expect(reconcilePackageSubscription(sub.id,provider)).rejects.toThrow("account mismatch");
  });
  it("ignores Custom/legacy subscriptions without changing any profile",async()=>{
    sub.metadata={};expect(await reconcilePackageSubscription(sub.id,provider)).toBe(false);
    expect((await pool.query("select count(*)::int as n from profiles where stripe_subscription_id is not null")).rows[0].n).toBe(0);
  });
  it("never overwrites another customer/subscription on the profile",async()=>{
    await pool.query("update profiles set stripe_subscription_id='sub_other' where id='profile-a'");
    await expect(reconcilePackageSubscription(sub.id,provider)).rejects.toThrow("another subscription");
  });
  it("creates a session with the selected price and persisted account binding, without payment",async()=>{
    await pool.query("delete from vyva_package_checkouts");
    const url=await createPackageCheckout("account-a","profile-a","essential",provider);
    expect(url).toContain("https://checkout.stripe.com/");
    const [params,opts]=provider.checkout.sessions.create.mock.calls[0];
    expect(params).toMatchObject({mode:"subscription",line_items:[{price:PACKAGE_PLANS.essential.priceId,quantity:1}]});
    expect(opts.idempotencyKey).toBe(`vyva-package-${params.client_reference_id}`);
    expect((await pool.query("select account_id,profile_id,plan_id from vyva_package_checkouts")).rows[0]).toEqual({account_id:"account-a",profile_id:"profile-a",plan_id:"essential"});
    expect(await packageAllowance("profile-a")).toBeNull();
  });
  it("rolls back a failed checkout and rejects a mismatched amount",async()=>{
    await pool.query("delete from vyva_package_checkouts");provider.prices.retrieve.mockResolvedValue({active:true,livemode:true,currency:"eur",unit_amount:1,recurring:{interval:"month",interval_count:1}});
    await expect(createPackageCheckout("account-a","profile-a","essential",provider)).rejects.toThrow("price mismatch");
    expect(provider.checkout.sessions.create).not.toHaveBeenCalled();
  });
  it("switches package only after expiring the same account's unpaid checkout",async()=>{
    session.status="open";session.payment_status="unpaid";session.subscription=null;
    provider.checkout.sessions.expire=vi.fn(async()=>({...session,status:"expired"}));
    provider.checkout.sessions.create.mockImplementation(async(params:any)=>({...session,id:"cs_live_replacement_fixture",client_reference_id:params.client_reference_id}));
    await createPackageCheckout("account-a","profile-a","essential",provider);
    expect(provider.checkout.sessions.expire).toHaveBeenCalledWith(session.id);
    expect(provider.checkout.sessions.create.mock.calls[0][0].line_items).toEqual([{price:PACKAGE_PLANS.essential.priceId,quantity:1}]);
    const records=(await pool.query("select account_id,profile_id,plan_id,status from vyva_package_checkouts order by created_at")).rows;
    expect(records).toContainEqual({account_id:"account-a",profile_id:"profile-a",plan_id:"plus",status:"expired"});
    expect(records).toContainEqual({account_id:"account-a",profile_id:"profile-a",plan_id:"essential",status:"pending"});
    expect(await packageAllowance("profile-a")).toBeNull();
  });
  it("reuses the same unpaid package without expiring or duplicating it",async()=>{
    session.status="open";session.payment_status="unpaid";session.subscription=null;
    provider.checkout.sessions.expire=vi.fn();
    expect(await createPackageCheckout("account-a","profile-a","plus",provider)).toBe(session.url);
    expect(provider.checkout.sessions.expire).not.toHaveBeenCalled();expect(provider.checkout.sessions.create).not.toHaveBeenCalled();
  });
  it("never closes another account's checkout or a completed checkout",async()=>{
    provider.checkout.sessions.expire=vi.fn();
    await expect(createPackageCheckout("account-b","profile-a","essential",provider)).rejects.toThrow("already open");
    await expect(createPackageCheckout("account-a","profile-a","essential",provider)).rejects.toThrow("being processed");
    expect(provider.checkout.sessions.expire).not.toHaveBeenCalled();expect(provider.checkout.sessions.create).not.toHaveBeenCalled();
  });
  it("does not create another checkout when expiration fails or races with payment",async()=>{
    session.status="open";session.payment_status="unpaid";session.subscription=null;
    provider.checkout.sessions.expire=vi.fn(async()=>{throw new Error("Session already completed");});
    await expect(createPackageCheckout("account-a","profile-a","premium",provider)).rejects.toThrow("already completed");
    expect(provider.checkout.sessions.create).not.toHaveBeenCalled();
    expect((await pool.query("select status from vyva_package_checkouts")).rows).toEqual([{status:"pending"}]);
  });
  it("reuses an existing billing customer rather than linking a second one",async()=>{
    await pool.query("delete from vyva_package_checkouts");await pool.query("update profiles set stripe_customer_id='cus_existing' where id='profile-a'");
    await createPackageCheckout("account-a","profile-a","plus",provider);
    expect(provider.checkout.sessions.create.mock.calls[0][0].customer).toBe("cus_existing");
  });
  it("rejects billing customers already attached to another profile",async()=>{
    await pool.query("update profiles set stripe_customer_id=$1 where id='profile-b'",[sub.customer]);
    await expect(reconcilePackageSubscription(sub.id,provider)).rejects.toThrow("belongs to another profile");
  });
  it("verifies signed webhooks using raw bytes; unsigned requests cannot write",async()=>{
    const app=express();app.post("/webhook",express.raw({type:"application/json"}),packageBillingWebhook);
    const body=JSON.stringify({id:"evt_fixture",object:"event",livemode:true,type:"customer.subscription.updated",data:{object:{object:"subscription",id:sub.id}}});
    expect((await request(app).post("/webhook").set("Content-Type","application/json").send(body)).status).toBe(400);
    const signature=provider.webhooks.generateTestHeaderString({payload:body,secret});
    expect((await request(app).post("/webhook").set("Content-Type","application/json").set("stripe-signature",signature).send(body)).status).toBe(200);
    expect((await packageAllowance("profile-a"))!.allowance_minutes).toBe(150);
  });
  it("requires authentication for checkout and balance; rejects a caregiver checkout",async()=>{
    const app=express();app.use(express.json());app.use("/packages",packageBillingRouter);
    expect((await request(app).post("/packages/checkout").send({plan_id:"plus"})).status).toBe(401);
    expect((await request(app).get("/packages/allowance")).status).toBe(401);
    const authApp=express();authApp.use(express.json());authApp.use((req,_res,next)=>{req.user={id:"account-a"};next();});authApp.use("/packages",packageBillingRouter);
    mocks.context.mockResolvedValue({profileId:"profile-a",role:"caregiver"});
    expect((await request(authApp).post("/packages/checkout").send({plan_id:"plus"})).status).toBe(409);
  });
  it("creates one dedicated webhook and stores only an encrypted secret; repeated setup is read-only",async()=>{
    delete process.env.STRIPE_PACKAGE_WEBHOOK_SECRET;
    const endpoint={id:"we_fixture",secret,status:"enabled",url:"https://v2.vyva.life/api/billing/packages/webhook",enabled_events:["checkout.session.completed","checkout.session.async_payment_succeeded","invoice.paid","invoice.payment_failed","customer.subscription.created","customer.subscription.updated","customer.subscription.deleted"]};
    provider.webhookEndpoints={create:vi.fn(async()=>endpoint),retrieve:vi.fn(async()=>endpoint)};
    const result=await configurePackageWebhook(provider);
    expect(result).toEqual({configured:true,endpointId:"we_fixture",accountId:"acct_1Pco49IaJLWzMSyC"});
    expect(JSON.stringify(result)).not.toContain(secret);
    expect((await pool.query("select encrypted_secret from vyva_package_webhook_config")).rows[0].encrypted_secret).not.toContain(secret);
    expect(await packageWebhookSecret()).toBe(secret);
    await configurePackageWebhook(provider);expect(provider.webhookEndpoints.create).toHaveBeenCalledTimes(1);
  });
  it("tests all three checkout permissions and expires every session without a subscription or contact",async()=>{
    const endpoint={id:"we_fixture",secret,status:"enabled",url:"https://v2.vyva.life/api/billing/packages/webhook",enabled_events:["checkout.session.completed","checkout.session.async_payment_succeeded","invoice.paid","invoice.payment_failed","customer.subscription.created","customer.subscription.updated","customer.subscription.deleted"]};
    provider.webhookEndpoints={create:vi.fn(async()=>endpoint),retrieve:vi.fn(async()=>endpoint)};
    await configurePackageWebhook(provider);
    provider.checkout.sessions.create.mockImplementation(async(params:any)=>({id:`cs_live_${params.line_items[0].price}`,livemode:true,status:"open",currency:"eur",amount_total:Object.values(PACKAGE_PLANS).find(p=>p.priceId===params.line_items[0].price)!.cents,subscription:null}));
    provider.checkout.sessions.expire=vi.fn(async(id:string)=>({id,status:"expired"}));
    const result=await testPackageCheckouts(provider);
    expect(result).toMatchObject({passed:true,chargesMade:0,messagesSent:0,results:[{minutes:60,checkoutExpired:true},{minutes:150,checkoutExpired:true},{minutes:300,checkoutExpired:true}]});
    expect(provider.checkout.sessions.expire).toHaveBeenCalledTimes(3);
    for(const [params] of provider.checkout.sessions.create.mock.calls) {expect(params.customer).toBeUndefined();expect(params.customer_email).toBeUndefined();}
    expect(provider.subscriptions.retrieve).not.toHaveBeenCalled();
    expect((await pool.query("select count(*)::int as n from vyva_package_periods")).rows[0].n).toBe(0);
  });
});
