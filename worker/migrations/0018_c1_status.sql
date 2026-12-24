-- C1 uses the existing custom device storage. Non-null marks a C1 enrollment.
ALTER TABLE operation_devices ADD COLUMN c1_status TEXT;
