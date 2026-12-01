-- FotoFlow – Fakturering i Billy og priser pr. kunde
-- Kør i Supabase: SQL Editor → New query → indsæt → Run

-- Kundens egne priser på pakker og tillæg (matcher på navn, som sagerne gemmer dem)
CREATE TABLE IF NOT EXISTS kunde_priser (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  kunde_id UUID NOT NULL REFERENCES kunder(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('pakke', 'tillaeg')),
  navn TEXT NOT NULL,
  pris NUMERIC NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (kunde_id, type, navn)
);

ALTER TABLE kunde_priser ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "auth_all" ON kunde_priser;
CREATE POLICY "auth_all" ON kunde_priser FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Rettede priser på den enkelte sag (NULL = følg kundens prisliste) og link til fakturaen i Billy
ALTER TABLE sager ADD COLUMN IF NOT EXISTS faktura_linjer JSONB;
ALTER TABLE sager ADD COLUMN IF NOT EXISTS billy_faktura_id TEXT;
ALTER TABLE sager ADD COLUMN IF NOT EXISTS faktureret_dato TIMESTAMPTZ;

-- Kundens kontakt i Billy (findes/oprettes første gang der faktureres)
ALTER TABLE kunder ADD COLUMN IF NOT EXISTS billy_contact_id TEXT;
