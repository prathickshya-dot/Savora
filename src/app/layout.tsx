import type { Metadata } from "next";
import { Manrope, Plus_Jakarta_Sans, Playfair_Display } from "next/font/google";
import Image from "next/image";
import "./globals.css";

const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin"],
});

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
});

const playfair = Playfair_Display({
  variable: "--font-playfair",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Savora — Your everyday kitchen",
  description: "Waste less. Save more. Make every ingredient count.",
  applicationName: "Savora",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Savora" },
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${manrope.variable} ${jakarta.variable} ${playfair.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">

        <style>{`
          @keyframes savoraWelcomeExit {
            0% {
              transform: translateY(0);
              opacity: 1;
            }
            100% {
              transform: translateY(-100%);
              opacity: 0;
              visibility: hidden;
              pointer-events: none;
            }
          }

          @keyframes savoraWelcomeEnter {
            from {
              opacity: 0;
              transform: translateY(30px);
            }
            to {
              opacity: 1;
              transform: translateY(0);
            }
          }
        `}</style>

        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 999999,
            background: "#F5F6EE",
            color: "#203D30",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            padding: "24px",
            animation: "savoraWelcomeExit 0.8s ease-in-out 2.5s forwards",
          }}
        >
          <Image
            src="/icon-192.png"
            alt="Savora"
            width={100}
            height={100}
            priority
            style={{
              borderRadius: "26px",
              animation: "savoraWelcomeEnter 0.8s ease both",
            }}
          />

          <h1
            style={{
              fontSize: "48px",
              fontWeight: 700,
              letterSpacing: "8px",
              marginTop: "24px",
              animation: "savoraWelcomeEnter 0.8s ease 0.3s both",
            }}
          >
            SAVORA
          </h1>

          <p
            style={{
              fontSize: "22px",
              fontWeight: 500,
              marginTop: "14px",
              animation: "savoraWelcomeEnter 0.8s ease 0.5s both",
            }}
          >
            Waste less. Save more.
          </p>

          <p
            style={{
              fontSize: "16px",
              color: "#758577",
              marginTop: "8px",
              animation: "savoraWelcomeEnter 0.8s ease 0.7s both",
            }}
          >
            Make every ingredient count.
          </p>
        </div>

        {children}

      </body>
    </html>
  );
}