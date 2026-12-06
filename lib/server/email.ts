// ============================================================
// lib/server/email.ts — optional email to patients (v0.60.0)
// ============================================================
// Sends through Resend when RESEND_API_KEY and RESEND_FROM are set in Vercel;
// otherwise does nothing and says so (the portal's own notifications and the
// link the physio copies still work). Never throws.
// ============================================================

export const emailConfigured = () => !!process.env.RESEND_API_KEY && !!process.env.RESEND_FROM;

export async function sendEmail(to: string, subject: string, text: string): Promise<"sent" | "off" | "failed"> {
  if (!emailConfigured()) return "off";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.RESEND_FROM, to: [to], subject, text }),
      cache: "no-store",
    });
    return res.ok ? "sent" : "failed";
  } catch { return "failed"; }
}
