// Your Supabase project (Settings > API). The anon key is meant to be public: it can't read
// any table (row-level security), only sign people in and call the "web" function.
// SHOPIFY_LOGIN: "Sign in with an email code", the shop's own sign-in (Shopify customer accounts, Headless
// channel's Customer Account API client). Public values, not secrets.
window.DECK_CONFIG = {
  SUPABASE_URL: "https://tlsdxneezfgxgfnqqidv.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRsc2R4bmVlemZneGdmbnFxaWR2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMxOTgwNzEsImV4cCI6MjEwODc3NDA3MX0.HvbG12dHvOMtW1wD1ajZH5lSS2Qp84PXgV9JOUnJLGg",
  SHOPIFY_LOGIN: {
    AUTHORIZE_URL: "https://account.thinkcalc.co.uk/authentication/oauth/authorize",
    CLIENT_ID: "bea10ff6-de9c-4b94-896e-5d0d7f8d87f8",
  },
};
