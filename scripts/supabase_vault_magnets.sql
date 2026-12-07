-- ============================================================================
-- VIDEM BÓVEDA COMPARTIDA DE MAGNETS (Enriquecimiento Colaborativo de Catálogo)
-- Ejecutar en Supabase SQL Editor (idempotente)
-- ============================================================================

CREATE TABLE IF NOT EXISTS videm_vault_magnets (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    imdb_id VARCHAR(32) NOT NULL,
    media_type VARCHAR(16) NOT NULL DEFAULT 'movie' CHECK (media_type IN ('movie', 'series', 'anime')),
    season INT DEFAULT NULL,
    episode INT DEFAULT NULL,
    title VARCHAR(200) NOT NULL,
    info_hash VARCHAR(64) NOT NULL,
    file_idx INT DEFAULT NULL,
    filename VARCHAR(300) DEFAULT NULL,
    audio_region VARCHAR(16) NOT NULL DEFAULT 'latam' CHECK (audio_region IN ('latam', 'es', 'original')),
    quality VARCHAR(20) DEFAULT '1080p',
    source VARCHAR(30) DEFAULT 'manual_admin',
    added_by VARCHAR(80) DEFAULT 'admin',
    active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vault_imdb_type ON videm_vault_magnets(imdb_id, media_type, active);
CREATE UNIQUE INDEX IF NOT EXISTS idx_vault_unique_hash ON videm_vault_magnets(imdb_id, COALESCE(season, 0), COALESCE(episode, 0), info_hash);

-- Seguridad RLS (0 alertas en Supabase Security Advisor; la API usa service_role)
ALTER TABLE videm_vault_magnets ENABLE ROW LEVEL SECURITY;
