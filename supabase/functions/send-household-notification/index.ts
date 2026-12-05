import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const categories: Record<string, string> = { task_assignment: "task_assignments", task_reminder: "task_reminders", task_completion: "task_completions", shopping_update: "shopping_updates", household_update: "household_updates", hogarbot_suggestion: "hogarbot_suggestions" };
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!, service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authorization = req.headers.get("Authorization");
    if (!authorization) return new Response("Unauthorized", { status: 401, headers: cors });
    const auth = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
    const { data: userData, error: userError } = await auth.auth.getUser();
    if (userError || !userData.user) return new Response("Unauthorized", { status: 401, headers: cors });
    const input = await req.json(), { household_id, recipient_user_id, title, body, category, data } = input;
    if (!household_id || !recipient_user_id || typeof title !== "string" || typeof body !== "string" || title.length > 100 || body.length > 300 || !categories[category])
      return new Response(JSON.stringify({ error: "Invalid payload" }), { status: 400, headers: { ...cors, "Content-Type": "application/json" } });
    const db = createClient(url, service, { auth: { persistSession: false } });
    const [h, sender, recipient] = await Promise.all([
      db.from("households").select("id,owner_id").eq("id", household_id).maybeSingle(),
      db.from("household_members").select("user_id").eq("household_id", household_id).eq("user_id", userData.user.id).maybeSingle(),
      db.from("household_members").select("user_id").eq("household_id", household_id).eq("user_id", recipient_user_id).maybeSingle()
    ]);
    if (!h.data || !(h.data.owner_id === userData.user.id || sender.data) || !(h.data.owner_id === recipient_user_id || recipient.data))
      return new Response(JSON.stringify({ error: "Household membership required" }), { status: 403, headers: { ...cors, "Content-Type": "application/json" } });
    const prefColumn = categories[category];
    const { data: pref } = await db.from("notification_preferences").select(prefColumn).eq("user_id", recipient_user_id).maybeSingle();
    if (pref && pref[prefColumn] === false) return new Response(JSON.stringify({ sent: 0, skipped: "preference_disabled" }), { headers: { ...cors, "Content-Type": "application/json" } });
    const { data: devices, error } = await db.from("push_subscriptions").select("expo_push_token").eq("user_id", recipient_user_id).eq("enabled", true);
    if (error) throw error;
    if (!devices?.length) return new Response(JSON.stringify({ sent: 0, skipped: "no_active_devices" }), { headers: { ...cors, "Content-Type": "application/json" } });
    const messages = devices.map((device) => ({ to: device.expo_push_token, sound: "default", title, body, data: { ...(data && typeof data === "object" ? data : {}), category, household_id }, priority: "default", channelId: "hogar-feliz" }));
    const response = await fetch("https://exp.host/--/api/v2/push/send", { method: "POST", headers: { "Accept": "application/json", "Content-Type": "application/json" }, body: JSON.stringify(messages) });
    const result = await response.json();
    if (!response.ok) throw new Error("Push provider request failed");
    return new Response(JSON.stringify({ sent: messages.length, provider: result }), { headers: { ...cors, "Content-Type": "application/json" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected error";
    return new Response(JSON.stringify({ error: message }), { status: 400, headers: { ...cors, "Content-Type": "application/json" } });
  }
});