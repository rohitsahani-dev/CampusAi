-- CAMPUS AI — Migration 004: User Preferences, Theme Onboarding & Institution Branding
-- Minimal additive columns on existing tables (zero duplicate settings tables, RLS untouched).

ALTER TABLE institutions
  ADD COLUMN IF NOT EXISTS banner_url TEXT NOT NULL DEFAULT '';

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS theme_preference TEXT NOT NULL DEFAULT 'dark',
  ADD COLUMN IF NOT EXISTS theme_onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS preferences JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_theme_preference_check'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_theme_preference_check
      CHECK (theme_preference IN ('dark', 'light'));
  END IF;
END $$;

-- Ensure runtime role campus_app retains access to updated columns if it exists
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campus_app') THEN
    GRANT SELECT, INSERT, UPDATE ON institutions TO campus_app;
    GRANT SELECT, INSERT, UPDATE ON users TO campus_app;
  END IF;
END $$;
