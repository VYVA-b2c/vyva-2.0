-- Supabase replays this directory on an empty preview database, before Drizzle
-- has provisioned the three dependencies of the package migrations. Match
-- shared/schema.ts and migrations/0010_subscription_plans_and_tiers.sql.
-- Never change an existing relation, its rows, policies, grants or defaults.
do $prerequisites$
begin
  if to_regclass('public.profiles') is null then
    if to_regtype('public.onboarding_channel') is null then
      CREATE TYPE "public"."onboarding_channel" AS ENUM('voice', 'web_form', 'whatsapp', 'proxy_web', 'admin_template');
    end if;
    if to_regtype('public.onboarding_stage') is null then
      CREATE TYPE "public"."onboarding_stage" AS ENUM('stage_1_identity', 'stage_2_preferences', 'stage_3_health', 'stage_4_care_team', 'stage_5_consent', 'complete');
    end if;
    CREATE TABLE public.profiles (
      "id" text PRIMARY KEY NOT NULL,
      "full_name" text,
      "date_of_birth" text,
      "language" text DEFAULT 'es' NOT NULL,
      "language_preference" text,
      "deployment" text DEFAULT 'standard' NOT NULL,
      "mem0_user_id" text,
      "stripe_customer_id" text,
      "stripe_subscription_id" text,
      "subscription_status" text DEFAULT 'trial' NOT NULL,
      "subscription_tier" text DEFAULT 'free' NOT NULL,
      "trial_ends_at" timestamp with time zone,
      "account_status" text DEFAULT 'enabled' NOT NULL,
      "role" text DEFAULT 'user' NOT NULL,
      "disabled_at" timestamp with time zone,
      "disabled_reason" text,
      "disabled_by" text,
      "preferred_name" text,
      "avatar_url" text,
      "phone_number" text,
      "email" text,
      "whatsapp_number" text,
      "contact_method" text,
      "channel_reports" text DEFAULT 'email',
      "channel_chats" text DEFAULT 'in-app',
      "channel_notifications" text DEFAULT 'whatsapp',
      "hybrid_channel_mode" boolean DEFAULT false,
      "facebook_url" text,
      "instagram_url" text,
      "country_code" text DEFAULT 'ES',
      "timezone" text DEFAULT 'Europe/Madrid',
      "current_stage" public.onboarding_stage DEFAULT 'stage_1_identity',
      "onboarding_channel" public.onboarding_channel,
      "proxy_initiator_id" text,
      "proxy_initiated_at" timestamp with time zone,
      "elder_confirm_token" text,
      "elder_confirmed_at" timestamp with time zone,
      "onboarding_complete" boolean DEFAULT false NOT NULL,
      "stage_1_completed_at" timestamp with time zone,
      "stage_2_completed_at" timestamp with time zone,
      "stage_3_completed_at" timestamp with time zone,
      "stage_4_completed_at" timestamp with time zone,
      "stage_5_completed_at" timestamp with time zone,
      "address_line_1" text,
      "city" text,
      "region" text,
      "postcode" text,
      "caregiver_name" text,
      "caregiver_contact" text,
      "gp_name" text,
      "gp_phone" text,
      "gp_email" text,
      "gp_address" text,
      "gp_maps_url" text,
      "gp_place_id" text,
      "known_allergies" text[],
      "social_enabled" boolean DEFAULT false,
      "discoverable" boolean DEFAULT false,
      "match_opt_in" boolean DEFAULT false,
      "group_opt_in" boolean DEFAULT false,
      "data_sharing_consent" jsonb DEFAULT '{}'::jsonb,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL,
      "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
      CONSTRAINT "profiles_elder_confirm_token_unique" UNIQUE("elder_confirm_token")
    );
    alter table public.profiles enable row level security;
    revoke all on public.profiles from public, anon, authenticated;
  end if;

  if to_regclass('public.subscription_plans') is null then
    create table public.subscription_plans (
      id uuid primary key default gen_random_uuid(),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      plan_id text not null unique,
      name text not null,
      description text,
      price_eur integer not null default 0,
      price_gbp integer not null default 0,
      billing_interval text default 'month',
      trial_days integer default 14,
      stripe_price_id_eur text,
      stripe_price_id_gbp text,
      features text[],
      is_active boolean not null default true,
      is_public boolean not null default true,
      sort_order integer default 0
    );
    create index subscription_plans_public_idx
      on public.subscription_plans(is_active, is_public, sort_order);
    alter table public.subscription_plans enable row level security;
    revoke all on public.subscription_plans from public, anon, authenticated;
  end if;

  if to_regclass('public.tier_entitlements') is null then
    create table public.tier_entitlements (
      id uuid primary key default gen_random_uuid(),
      tier text not null unique,
      display_name text not null,
      description text,
      voice_assistant boolean not null default false,
      medication_tracking boolean not null default false,
      symptom_check boolean not null default false,
      concierge boolean not null default false,
      caregiver_dashboard boolean not null default false,
      custom_features jsonb not null default '{}'::jsonb,
      is_active boolean not null default true,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create index tier_entitlements_active_idx
      on public.tier_entitlements(is_active, tier);
    alter table public.tier_entitlements enable row level security;
    revoke all on public.tier_entitlements from public, anon, authenticated;
  end if;
end;
$prerequisites$;
