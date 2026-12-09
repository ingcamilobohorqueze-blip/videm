-- ============================================================================
-- VIDEM SNIPER TRACKER - SEGUIMIENTO COMERCIAL SEMANAL EN VIVO (CO / ES / US)
-- Ejecutar una sola vez en Supabase SQL Editor (idempotente)
-- ============================================================================

-- 1. MÉTRICAS SEMANALES POR SEDE (5 KPIs + Cadencia L/M/V + Notas de Reunión)
CREATE TABLE IF NOT EXISTS sniper_weekly_metrics (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    week_start DATE NOT NULL,
    region VARCHAR(10) NOT NULL CHECK (region IN ('CO', 'ES', 'US')),
    contacts_ring1 INT NOT NULL DEFAULT 0,
    contacts_ring2 INT NOT NULL DEFAULT 0,
    demos_activated INT NOT NULL DEFAULT 0,
    closed_sales INT NOT NULL DEFAULT 0,
    active_allies INT NOT NULL DEFAULT 0,
    referrals_generated INT NOT NULL DEFAULT 0,
    flyers_delivered INT NOT NULL DEFAULT 0,
    monday_meeting_done BOOLEAN NOT NULL DEFAULT FALSE,
    wednesday_curation_done BOOLEAN NOT NULL DEFAULT FALSE,
    thursday_concierge_done BOOLEAN NOT NULL DEFAULT FALSE,
    friday_video_done BOOLEAN NOT NULL DEFAULT FALSE,
    notes TEXT DEFAULT '',
    updated_by VARCHAR(80),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE (week_start, region)
);

-- 2. PIPELINE SNIPER (Anillo 1: Círculo Cercano | Anillo 2: Gremio Entretenimiento)
CREATE TABLE IF NOT EXISTS sniper_prospects (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    week_start DATE NOT NULL,
    region VARCHAR(10) NOT NULL DEFAULT 'CO' CHECK (region IN ('CO', 'ES', 'US')),
    name VARCHAR(140) NOT NULL,
    contact VARCHAR(100) DEFAULT '',
    ring VARCHAR(20) NOT NULL DEFAULT 'anillo1' CHECK (ring IN ('anillo1', 'anillo2')),
    category VARCHAR(60) NOT NULL DEFAULT 'Círculo Cercano',
    status VARCHAR(30) NOT NULL DEFAULT 'Pendiente' CHECK (status IN ('Pendiente', 'Contactado', 'Demo 2h', 'Cerrado', 'Aliado Activo', 'Pausado')),
    flyers_given INT NOT NULL DEFAULT 0,
    notes TEXT DEFAULT '',
    owner_username VARCHAR(60),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sniper_metrics_week ON sniper_weekly_metrics(week_start);
CREATE INDEX IF NOT EXISTS idx_sniper_prospects_week ON sniper_prospects(week_start, region);
