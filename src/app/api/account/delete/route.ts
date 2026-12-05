import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export async function POST(request: Request) {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const publicKey =
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const secretKey = process.env.SUPABASE_SECRET_KEY;

    if (!url || !publicKey || !secretKey) {
      return NextResponse.json(
        { error: "Account deletion is not configured." },
        { status: 503 }
      );
    }

    const token = request.headers
      .get("authorization")
      ?.match(/^Bearer ([\w.-]+)$/)?.[1];

    if (!token) {
      return NextResponse.json(
        { error: "Please sign in again." },
        { status: 401 }
      );
    }

    const authClient = createClient(url, publicKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      }
    });

    const { data, error } =
      await authClient.auth.getUser(token);

    if (error || !data.user) {
      return NextResponse.json(
        { error: "Invalid session. Please sign in again." },
        { status: 401 }
      );
    }

    const body = await request.json();

    if (body.confirmation !== "DELETE") {
      return NextResponse.json(
        { error: "Deletion was not confirmed." },
        { status: 400 }
      );
    }

    const admin = createClient(url, secretKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      }
    });

    const { error: deleteError } =
      await admin.auth.admin.deleteUser(
        data.user.id,
        false
      );

    if (deleteError) {
      return NextResponse.json(
        { error: "Account deletion failed. Please try again." },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });

  } catch {
    return NextResponse.json(
      { error: "Unable to delete account." },
      { status: 500 }
    );
  }
}