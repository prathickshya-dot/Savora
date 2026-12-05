import { createClient } from "@supabase/supabase-js";
import * as webpush from "web-push";

const dryRun = process.argv.includes("--dry-run");

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  }
);

webpush.setVapidDetails(
  process.env.VAPID_SUBJECT,
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY
);

function localDate(timezone) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone || "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function validEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      [
        "fcm.googleapis.com",
        "updates.push.services.mozilla.com",
        "web.push.apple.com"
      ].includes(url.hostname);
  } catch {
    return false;
  }
}

async function send(device, key, title, body, view) {
  if (!validEndpoint(device.endpoint)) return;
  if (device.subscription?.endpoint !== device.endpoint) return;

  if (dryRun) {
    console.log("Reminder ready:", title);
    return;
  }

  const claim = {
    endpoint: device.endpoint,
    notification_key: key
  };

  const { error } = await supabase
    .from("savora_notification_history")
    .insert(claim);

  if (error?.code === "23505") return;
  if (error) throw error;

  try {
    await webpush.sendNotification(
      device.subscription,
      JSON.stringify({
        title,
        body,
        url: `/?view=${view}`
      }),
      { TTL: 3600 }
    );

    console.log("Notification sent:", title);

  } catch (error) {
    if ([404, 410].includes(error.statusCode)) {
      await supabase
        .from("savora_push_subscriptions")
        .delete()
        .eq("endpoint", device.endpoint);
    } else {
      await supabase
        .from("savora_notification_history")
        .delete()
        .match(claim);
    }

    console.error("Delivery failed:", error.statusCode);
  }
}

async function processDevice(device) {
  const today = localDate(device.timezone);
  const month = today.slice(0, 7);

  const { data: row, error } = await supabase
    .from("savora_user_data")
    .select("data")
    .eq("user_id", device.user_id)
    .maybeSingle();

  if (error) throw error;
  if (!row) return;

  const data = row.data;
  const preferences = data.preferences?.reminderPreferences || [];

  const inventory = data.inventory || [];

  const due = inventory.filter(item => {
    if (item.quantity === 0) return false;

    const date =
      item.dateKind === "confirmed_package_date"
        ? item.actualPackageDate || item.useBy
        : item.dateKind === "estimated_storage_reminder"
          ? item.estimatedReminderDate || item.useBy
          : item.dateKind === "check_storage_conditions"
            ? item.useBy
            : "";

    return date && date <= today;
  });

  if (
    preferences.includes("Grocery expiry reminders")
    && due.length
  ) {
    await send(
      device,
      `freshness:${today}`,
      "Savora Freshness Reminder",
      "Some groceries need a freshness or package-date check.",
      "kitchen"
    );
  }

  const pending = (data.shopping || [])
    .filter(item => !item.checked);

  if (
    preferences.includes("Shopping reminders")
    && pending.length
  ) {
    await send(
      device,
      `shopping:${today}`,
      "Savora Shopping Reminder",
      "You have pending items on your shopping list.",
      "shop"
    );
  }

  const spent = (data.expenses || [])
    .filter(item => item.date?.startsWith(month))
    .reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

  const budget = Number(data.budget) || 0;

  if (
    preferences.includes("Budget alerts")
    && budget > 0
    && spent >= budget * 0.8
  ) {
    const exceeded = spent >= budget;

    await send(
      device,
      `budget:${month}:${exceeded ? "limit" : "80"}`,
      "Savora Budget Alert",
      exceeded
        ? "You have reached or exceeded your grocery budget."
        : "You have used at least 80% of your grocery budget.",
      "budget"
    );
  }

  const meals = (data.plannedMeals || [])
    .filter(meal => meal.date === today);

  if (
    preferences.includes("Planned meal reminders")
    && meals.length
  ) {
    await send(
      device,
      `meals:${today}`,
      "Savora Meal Planner",
      "You have meals planned for today.",
      "planner"
    );
  }
}

async function run() {
  const { data: devices, error } = await supabase
    .from("savora_push_subscriptions")
    .select("endpoint,user_id,subscription,timezone");

  if (error) throw error;

  console.log("Registered devices:", devices.length);

  for (const device of devices) {
    try {
      await processDevice(device);
    } catch (error) {
      console.error("Reminder check failed:", error.code || "unknown");
    }
  }

  console.log("Savora reminder check completed.");
}

run().catch(error => {
  console.error("Scheduler failed:", error.code || error.message);
  process.exitCode = 1;
});