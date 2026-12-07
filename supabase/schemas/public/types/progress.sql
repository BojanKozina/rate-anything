CREATE TYPE "public"."progress" AS ENUM (
  'not_started',
  'in_progress',
  'finished',
  'shelved',
  'gave_up'
);
