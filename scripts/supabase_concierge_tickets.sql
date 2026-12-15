-- ============================================================================
-- VIDEM CONCIERGE TICKETS (Solicitudes Automáticas desde Smart TV -> WhatsApp)
-- Ejecutar una sola vez en Supabase SQL Editor (idempotente + RLS activo)
-- ============================================================================

CREATE TABLE IF NOT EXISTS videm_concierge_tickets (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    client_name VARCHAR(140) NOT NULL DEFAULT 'Cliente VIP',
    client_phone VARCHAR(40) DEFAULT NULL,
    client_region VARCHAR(10) DEFAULT 'CO',
    imdb_id VARCHAR(32) NOT NULL,
    media_type VARCHAR(16) NOT NULL DEFAULT 'movie' CHECK (media_type IN ('movie', 'series', 'anime')),
    season INT DEFAULT NULL,
    episode INT DEFAULT NULL,
    title VARCHAR(220) NOT NULL,
    reason VARCHAR(32) NOT NULL DEFAULT 'audio_latino',
    status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    resolved_at TIMESTAMP WITH TIME ZONE DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_concierge_tickets_status ON videm_concierge_tickets(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_concierge_tickets_imdb ON videm_concierge_tickets(imdb_id, status);

-- Seguridad RLS (0 alertas en Supabase Security Advisor; el backend usa service_role)
ALTER TABLE videm_concierge_tickets ENABLE ROW LEVEL SECURITY;
