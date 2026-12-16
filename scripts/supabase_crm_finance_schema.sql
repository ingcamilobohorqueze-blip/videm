-- ============================================================================
-- VIDEM CORE - CRM MULTI-ROL, FINANZAS (LEVANNA S.A.S. & LLC), COMISIONES Y REFERIDOS
-- Ejecutar en Supabase SQL Editor (idempotente: usa IF NOT EXISTS)
-- ============================================================================

-- 1. EQUIPO & ROLES DE ACCESO (videm.tv/admin)
CREATE TABLE IF NOT EXISTS team_members (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(120),
    role VARCHAR(30) NOT NULL CHECK (role IN ('superadmin', 'finance_ops', 'advisor', 'ally')),
    tier VARCHAR(30) NOT NULL DEFAULT 'sales_co_us' CHECK (tier IN ('owner', 'finance', 'partner_es', 'sales_co_us', 'ally_one_shot', 'ally_creator')),
    region VARCHAR(10) NOT NULL DEFAULT 'CO' CHECK (region IN ('ALL', 'ES', 'CO', 'US')),
    renewal_rate NUMERIC(4,2) NOT NULL DEFAULT 1.00, -- 1.00 igual en venta nueva y mantenimiento (50% ES / 40% CO-US)
    advisor_code VARCHAR(40) UNIQUE,
    pass_hash VARCHAR(128) NOT NULL,
    active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 2. CLIENTES CRM (Con Atribución, Referidos y Datos Técnicos Protegidos)
CREATE TABLE IF NOT EXISTS crm_clients (
    id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    phone VARCHAR(60) NOT NULL,
    region VARCHAR(10) NOT NULL DEFAULT 'CO' CHECK (region IN ('CO', 'ES', 'US')),
    currency VARCHAR(10) NOT NULL DEFAULT 'COP' CHECK (currency IN ('COP', 'EUR', 'USD')),
    entity VARCHAR(30) NOT NULL DEFAULT 'levanna_sas' CHECK (entity IN ('levanna_sas', 'levanna_llc')),
    plan VARCHAR(80) NOT NULL,
    price_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    price_label VARCHAR(60),
    audio_region VARCHAR(10) DEFAULT 'latam' CHECK (audio_region IN ('latam', 'es')),
    -- Campos técnicos (solo visibles para superadmin y finance_ops, jamás enviados a advisors)
    stremio_user VARCHAR(150),
    stremio_pass VARCHAR(150),
    rd_email VARCHAR(150),
    rd_username_suggested VARCHAR(100),
    rd_token TEXT,
    -- Estado & Atribución
    status VARCHAR(30) NOT NULL DEFAULT 'Pendiente Pago',
    source_type VARCHAR(30) NOT NULL DEFAULT 'organic' CHECK (source_type IN ('advisor', 'referral', 'organic', 'flyer', 'ally_one_shot', 'ally_creator')),
    advisor_id UUID REFERENCES team_members(id) ON DELETE SET NULL,
    ally_id UUID REFERENCES team_members(id) ON DELETE SET NULL,
    referred_by_client_id VARCHAR(64) REFERENCES crm_clients(id) ON DELETE SET NULL,
    referral_code VARCHAR(40) UNIQUE,
    referral_bonus_days_pending INT NOT NULL DEFAULT 0,
    start_date TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    end_date TIMESTAMP WITH TIME ZONE NOT NULL,
    notes TEXT DEFAULT '',
    created_by VARCHAR(60),
    approved_by VARCHAR(60),
    approved_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 3. PAGOS & COMISIONES (Control exclusivo de aprobación y liquidación por Natalia / Super Admin)
CREATE TABLE IF NOT EXISTS crm_payments (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    client_id VARCHAR(64) REFERENCES crm_clients(id) ON DELETE CASCADE,
    client_name VARCHAR(150),
    advisor_id UUID REFERENCES team_members(id) ON DELETE SET NULL,
    payment_type VARCHAR(20) NOT NULL DEFAULT 'new' CHECK (payment_type IN ('new', 'renewal')),
    plan VARCHAR(80) NOT NULL,
    region VARCHAR(10) NOT NULL DEFAULT 'CO',
    entity VARCHAR(30) NOT NULL DEFAULT 'levanna_sas',
    currency VARCHAR(10) NOT NULL DEFAULT 'COP',
    amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    gateway VARCHAR(40) DEFAULT 'Wompi',
    reference TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    is_referral_first_month BOOLEAN DEFAULT FALSE,
    rd_cost_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    backend_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    gateway_fee_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    net_profit_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    commission_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    commission_status VARCHAR(20) NOT NULL DEFAULT 'none' CHECK (commission_status IN ('none', 'pending_payout', 'paid')),
    commission_paid_at TIMESTAMP WITH TIME ZONE,
    commission_paid_by VARCHAR(60),
    commission_payout_note TEXT,
    ally_id UUID REFERENCES team_members(id) ON DELETE SET NULL,
    ally_commission_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    ally_commission_status VARCHAR(20) NOT NULL DEFAULT 'none' CHECK (ally_commission_status IN ('none', 'pending_payout', 'paid')),
    ally_commission_paid_at TIMESTAMP WITH TIME ZONE,
    ally_commission_paid_by VARCHAR(60),
    ally_commission_payout_note TEXT,
    approved_by VARCHAR(60),
    approved_at TIMESTAMP WITH TIME ZONE,
    created_by VARCHAR(60),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 4. REFERIDOS (Seguimiento de +30 días y reserva óptima de Real-Debrid)
CREATE TABLE IF NOT EXISTS crm_referrals (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    referrer_client_id VARCHAR(64) REFERENCES crm_clients(id) ON DELETE CASCADE,
    referred_client_id VARCHAR(64) REFERENCES crm_clients(id) ON DELETE CASCADE,
    payment_id UUID REFERENCES crm_payments(id) ON DELETE SET NULL,
    bonus_days INT NOT NULL DEFAULT 30,
    status VARCHAR(30) NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('pending_approval', 'approved_pending_rd', 'provisioned_rd', 'rejected')),
    approved_by VARCHAR(60),
    approved_at TIMESTAMP WITH TIME ZONE,
    provisioned_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 5. EGRESOS & PAGOS A PROVEEDORES (Separado por Levanna S.A.S. y Levanna LLC)
CREATE TABLE IF NOT EXISTS crm_expenses (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    entity VARCHAR(30) NOT NULL DEFAULT 'levanna_sas' CHECK (entity IN ('levanna_sas', 'levanna_llc')),
    currency VARCHAR(10) NOT NULL DEFAULT 'COP' CHECK (currency IN ('COP', 'EUR', 'USD')),
    category VARCHAR(40) NOT NULL DEFAULT 'Real-Debrid',
    provider_name VARCHAR(120) NOT NULL,
    amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    description TEXT,
    paid_by VARCHAR(60),
    paid_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ÍNDICES
CREATE INDEX IF NOT EXISTS idx_crm_clients_advisor ON crm_clients(advisor_id);
CREATE INDEX IF NOT EXISTS idx_crm_clients_status ON crm_clients(status);
CREATE INDEX IF NOT EXISTS idx_crm_clients_referral_code ON crm_clients(referral_code);
CREATE INDEX IF NOT EXISTS idx_crm_payments_status ON crm_payments(status);
CREATE INDEX IF NOT EXISTS idx_crm_payments_advisor ON crm_payments(advisor_id);
CREATE INDEX IF NOT EXISTS idx_crm_referrals_referrer ON crm_referrals(referrer_client_id);
CREATE INDEX IF NOT EXISTS idx_crm_expenses_entity ON crm_expenses(entity);

-- SEMILLA DE USUARIOS INICIALES (Hash SHA-256 con salt 'videm_rbac_v1:')
-- Claves iniciales (pueden cambiarse luego desde Super Admin):
--   camilo   -> VidemAdmin2026!
--   natalia  -> NataliaVidem2026!
--   espana   -> VidemES2026!
--   colombia -> VidemCO2026!
INSERT INTO team_members (username, full_name, email, role, tier, region, renewal_rate, advisor_code, pass_hash)
VALUES
  ('camilo',   'Camilo Bohórquez (Super Admin)',    'ing.camilobohorqueze@gmail.com', 'superadmin',  'owner',       'ALL', 1.00, 'VIDEM-HQ',   '02aed94bc31e0a193d40f71310f83a682781fc35a6395325cc5ee35603077391'),
  ('natalia',  'Natalia Arias (Finanzas & Control)', 'mona_arias@hotmail.com',        'finance_ops', 'finance',     'ALL', 1.00, 'LEVANNA-FIN','9e963d8b15c197f4dcf940bd3ecb133a839248319df81c7718158e694dae4d96'),
  ('espana',   'Socio España (Operación ES)',       NULL,                             'advisor',     'partner_es',  'ES',  1.00, 'ES-SOCIO',   'df112ad1ee85861bb48c40ed1c1592ddf94fd31dd58e39b2a89e811717869f91'),
  ('colombia', 'Asesor Colombia & USA',             NULL,                             'advisor',     'sales_co_us', 'CO',  1.00, 'CO-ASESOR',  'cb6fcb54b7b90db939d49de31531789ada5c26123ed1a0dbb36c1d5d0fce602c')
ON CONFLICT (username) DO NOTHING;

-- ============================================================================
-- MIGRACIÓN SEGURA PARA BASES DE DATOS YA EXISTENTES (Idempotente)
-- Ejecutar este bloque en Supabase SQL Editor para actualizar tablas ya creadas
-- ============================================================================
ALTER TABLE team_members DROP CONSTRAINT IF EXISTS team_members_role_check;
ALTER TABLE team_members ADD CONSTRAINT team_members_role_check CHECK (role IN ('superadmin', 'finance_ops', 'advisor', 'ally'));
ALTER TABLE team_members DROP CONSTRAINT IF EXISTS team_members_tier_check;
ALTER TABLE team_members ADD CONSTRAINT team_members_tier_check CHECK (tier IN ('owner', 'finance', 'partner_es', 'sales_co_us', 'ally_one_shot', 'ally_creator'));
UPDATE team_members SET renewal_rate = 1.00 WHERE role = 'advisor' AND renewal_rate < 1.00;

ALTER TABLE crm_clients DROP CONSTRAINT IF EXISTS crm_clients_source_type_check;
ALTER TABLE crm_clients ADD CONSTRAINT crm_clients_source_type_check CHECK (source_type IN ('advisor', 'referral', 'organic', 'flyer', 'ally_one_shot', 'ally_creator'));
ALTER TABLE crm_clients ADD COLUMN IF NOT EXISTS ally_id UUID REFERENCES team_members(id) ON DELETE SET NULL;

ALTER TABLE crm_payments ADD COLUMN IF NOT EXISTS rd_cost_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE crm_payments ADD COLUMN IF NOT EXISTS backend_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE crm_payments ADD COLUMN IF NOT EXISTS gateway_fee_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE crm_payments ADD COLUMN IF NOT EXISTS net_profit_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE crm_payments ADD COLUMN IF NOT EXISTS ally_id UUID REFERENCES team_members(id) ON DELETE SET NULL;
ALTER TABLE crm_payments ADD COLUMN IF NOT EXISTS ally_commission_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE crm_payments ADD COLUMN IF NOT EXISTS ally_commission_status VARCHAR(20) NOT NULL DEFAULT 'none' CHECK (ally_commission_status IN ('none', 'pending_payout', 'paid'));
ALTER TABLE crm_payments ADD COLUMN IF NOT EXISTS ally_commission_paid_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE crm_payments ADD COLUMN IF NOT EXISTS ally_commission_paid_by VARCHAR(60);
ALTER TABLE crm_payments ADD COLUMN IF NOT EXISTS ally_commission_payout_note TEXT;
CREATE INDEX IF NOT EXISTS idx_crm_payments_ally ON crm_payments(ally_id);

-- SEMILLA DE CLIENTES INICIALES (Migración base)
INSERT INTO crm_clients (id, name, phone, region, currency, entity, plan, price_amount, price_label, audio_region, stremio_user, stremio_pass, rd_email, rd_username_suggested, rd_token, status, source_type, referral_code, start_date, end_date, notes, created_by, approved_by)
VALUES
  ('cli-001', 'Camilo Andrés Bohórquez (Línea Personal RD)', '+57 310 331 1543', 'CO', 'EUR', 'levanna_llc', 'Trimestral VIP', 16, '16 € (~$72.000 COP)', 'latam', 'ing.camilobohorqueze@gmail.com', 'Cb0915271043', 'ing.camilobohorqueze@gmail.com', 'ingcamilobohorqueze', '5UUJR2B4K3EMRUUHAG3YCF2WCBYMTFUGFYUF7V4ZDCRV2CIYA3DQ', 'Activo', 'organic', 'VIDEM-CAMILO', '2026-10-26T00:00:00Z', '2027-01-26T23:59:59Z', 'Línea personal', 'camilo', 'camilo'),
  ('cli-002', 'Cuenta Demo VIDEM 4K (30D RD Activo)', '+57 301 556 8904', 'CO', 'COP', 'levanna_sas', 'Demo VIP', 0, 'Cortesía', 'latam', 'vip.8294@videm.tv', 'Videm4K.8294**', 'ing.camilobohorqueze@gmail.com', 'vip8294videmtv', '76N4SFYLKTKDADDLDIAGR6MDKCG7VQT2FMEGTQDQM3X5U2PFU6QQ', 'Demo', 'organic', 'VIDEM-DEMO', '2026-10-25T00:00:00Z', '2026-12-24T23:59:59Z', 'Cuenta Demo Maestra', 'camilo', 'camilo'),
  ('cli-003', 'John Bedoya (Vecino Conjunto)', '160399999680633@lid', 'CO', 'COP', 'levanna_sas', 'Pase Mensual Flex', 55000, '$55.000 COP', 'latam', 'vip.9299@videm.tv', 'Videm4K.9299!', 'ing.camilobohorquez.e@gmail.com', 'vip9299videmtv', '5MDPKLAAN2KYABXWZ55Z5TIVQZWJRLZVWAOGLS62YBPPNVVHNMQA', 'Activo', 'organic', 'VIDEM-JOHN99', '2026-10-26T19:00:00Z', '2026-11-26T23:59:59Z', '', 'camilo', 'camilo'),
  ('cli-004', 'Familia Arias Medina', '+34 613 163 922', 'ES', 'EUR', 'levanna_llc', 'Trimestral VIP', 25, '25,00 €', 'latam', 'vip.1320@videm.tv', 'Videm4K.1320!', 'ing.camilo.bohorquez.e@gmail.com', 'vip1320videmtv', 'MYAW5XPA3DMV2YSWATUATHSBZOG2YTYXG3IXU7K6LLUIIBSKSI5Q', 'Activo', 'advisor', 'VIDEM-ARIAS20', '2026-11-25T00:00:00Z', '2027-02-25T23:59:59Z', '', 'camilo', 'natalia')
ON CONFLICT (id) DO NOTHING;
