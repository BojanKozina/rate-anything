import { createClient } from '@supabase/supabase-js';

// vite/client types these as `any`, so a missing var would otherwise surface as a
// confusing createClient(undefined, undefined) failure at runtime.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY missing from .env.local');
}

export const supabase = createClient(supabaseUrl, supabasePublishableKey);
