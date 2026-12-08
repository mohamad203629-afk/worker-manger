const SUPABASE_URL ="https://qnaqttlxsxbulbvvbwjk.supabase.co/rest/v1/";
const SUPABASE_ANON_KEY = "sb_publishable_dhBSHZlj8d8kQhOt4O2qkQ_Pjry3VH";

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY
);