"use client";

import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

export default function SavoraPushNotifications({
  supabase
}: {
  supabase: SupabaseClient | null;
}) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function enableNotifications() {
    setBusy(true);

    try {
      if (
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) {
        throw new Error(
          "Push notifications are unavailable on this browser."
        );
      }

      const permission =
        await Notification.requestPermission();

      if (permission !== "granted") {
        throw new Error(
          "Allow notifications in your browser settings."
        );
      }

      const publicKey =
        process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

      if (!publicKey) {
        throw new Error("Notification public key is missing.");
      }

      await navigator.serviceWorker.register("/sw.js");

      const registration =
        await navigator.serviceWorker.ready;

      const base64 = publicKey
        .replace(/-/g, "+")
        .replace(/_/g, "/");

      const key = Uint8Array.from(
        atob(base64.padEnd(
          Math.ceil(base64.length / 4) * 4, "="
        )),
        character => character.charCodeAt(0)
      );

      const subscription =
        await registration.pushManager.getSubscription()
        || await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key
        });

      const session = await supabase?.auth.getSession();
      const token = session?.data.session?.access_token;

      if (!token) {
        throw new Error("Sign in to send a test notification.");
      }

      const response = await fetch(
        "/api/notifications/test",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify(subscription.toJSON())
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || "Notification failed."
        );
      }

      
      if (!supabase) {
        throw new Error("Supabase is unavailable.");
      }

      const {data: account} = await supabase.auth.getUser();

      if (!account.user) {
        throw new Error("Please sign in again.");
      }

      const {error: saveError} = await supabase
        .from("savora_push_subscriptions")
        .upsert({
          user_id: account.user.id,
          endpoint: subscription.endpoint,
          subscription: subscription.toJSON(),
          timezone: Intl.DateTimeFormat()
            .resolvedOptions().timeZone
        }, {onConflict: "endpoint"});

      if (saveError) {
        throw new Error(
          "Test sent, but device registration failed: "
          + saveError.message
        );
      }

      setMessage(
        "Notifications enabled and device registered!"
      );


    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Notification setup failed."
      );
    } finally {
      setBusy(false);
    }
  }

  async function disableNotifications() {
    try {
      const registration =
        await navigator.serviceWorker.getRegistration();

      const subscription =
        await registration?.pushManager.getSubscription();

      
      if (subscription && supabase) {
        const {error} = await supabase
          .from("savora_push_subscriptions")
          .delete()
          .eq("endpoint", subscription.endpoint);

        if (error) throw error;
      }

      await subscription?.unsubscribe();


      setMessage("Push subscription disabled on this device.");
    } catch {
      setMessage("Unable to disable notifications.");
    }
  }

  return (
    <div>
      <p className="settings-note">
        Enable and test Savora push notifications on this device.
      </p>

      <button
        className="primary-button"
        type="button"
        disabled={busy}
        onClick={enableNotifications}
      >
        {busy ? "Please wait..." : "Enable & test notifications"}
      </button>

      <button
        className="soft-button"
        type="button"
        disabled={busy}
        onClick={disableNotifications}
      >
        Disable notifications
      </button>

      <p className="settings-note" role="status">
        {message}
      </p>
    </div>
  );
}
