-- Class/spec slugs as WCL reports them (labels and signature even when an ID is unknown)
ALTER TABLE kill_healers ADD COLUMN class_slug TEXT;
ALTER TABLE kill_healers ADD COLUMN spec_slug TEXT;
