import { NextResponse } from "next/server";
import * as webpush from "web-push";
import {
  getAuthorizedKitchenContext,
  checkAiRateLimit
} from "@/lib/ai/server";

export async function POST(request: Request) {
  const auth = await getAuthorizedKitchenContext(request);

  if ("error" in auth) {
    return NextResponse.json(
      {error: auth.error},
      {status: auth.status}
    );
  }

  if (!checkAiRateLimit(auth.userId)) {
    return NextResponse.json(
      {error: "Please wait before trying again."},
      {status: 429}
    );
  }

  try {
    const subscription = await request.json();
    const url = new URL(subscription.endpoint);

    const allowed = [
      "fcm.googleapis.com",
      "updates.push.services.mozilla.com",
      "web.push.apple.com",
      "push.services.mozilla.com"
    ];

    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      !allowed.some(host =>
        url.hostname === host ||
        url.hostname.endsWith("." + host)
      )
    ) {
      return NextResponse.json(
        {error: "Unsupported push service."},
        {status: 400}
      );
    }

    const subject = process.env.VAPID_SUBJECT;
    const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;

    if (!subject || !publicKey || !privateKey) {
      return NextResponse.json(
        {error: "Notification keys are not configured."},
        {status: 503}
      );
    }

    webpush.setVapidDetails(
      subject, publicKey, privateKey
    );

    await webpush.sendNotification(
      subscription,
      JSON.stringify({
        title: "Welcome to Savora!",
        body: "Your Savora push notifications are working.",
        url: "/"
      }),
      {TTL: 60, timeout: 10000}
    );

    return NextResponse.json({success: true});

  } catch {
    return NextResponse.json(
      {error: "Push delivery failed. Check your keys and permission."},
      {status: 502}
    );
  }
}
