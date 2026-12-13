-- ============================================================================
-- VIDEM BÓVEDA DE SUBTÍTULOS SINCRONIZADOS (.srt)
-- Ejecutar una sola vez en Supabase SQL Editor (idempotente + RLS activo)
-- ============================================================================

CREATE TABLE IF NOT EXISTS videm_vault_subtitles (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    imdb_id VARCHAR(32) NOT NULL,
    media_type VARCHAR(16) NOT NULL DEFAULT 'movie' CHECK (media_type IN ('movie', 'series', 'anime')),
    season INT DEFAULT NULL,
    episode INT DEFAULT NULL,
    title VARCHAR(200) NOT NULL,
    lang VARCHAR(10) NOT NULL DEFAULT 'spa',
    label VARCHAR(160) DEFAULT 'VIDEM Sync 100%',
    srt_content TEXT NOT NULL,
    added_by VARCHAR(80) DEFAULT 'admin',
    active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vault_subs_imdb ON videm_vault_subtitles(imdb_id, active);

-- Seguridad RLS (0 alertas en Supabase Security Advisor; el backend usa service_role)
ALTER TABLE videm_vault_subtitles ENABLE ROW LEVEL SECURITY;
