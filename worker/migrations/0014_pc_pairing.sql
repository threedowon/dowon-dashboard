-- Existing installations keep their current PC ID and token hash.
ALTER TABLE operation_pcs ADD COLUMN pairing_hash TEXT;
ALTER TABLE operation_pcs ADD COLUMN pairing_expires INTEGER;
ALTER TABLE operation_pcs ADD COLUMN pairing_revision INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX operation_pc_pairing ON operation_pcs(pairing_hash) WHERE pairing_hash IS NOT NULL;
