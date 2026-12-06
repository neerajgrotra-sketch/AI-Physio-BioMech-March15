// /portal/join/<token> — a patient's own portal link (v0.62.0). The physio copies it from the patient's
// profile and sends it; it opens a "choose your password" page until it has been used once.
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { isPortalToken, linkState } from "@/lib/portal/portal";
import JoinForm from "@/components/portal/JoinForm";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export default async function Page({ params }: { params: { token: string } }) {
  const token = params.token;
  let found: { first: string; email: string; reset: boolean } | null = null;
  if (isPortalToken(token)) {
    const { data } = await getServiceClient().from("patients")
      .select("first_name, full_name, email, portal_token, portal_token_expires_at, portal_activated_at")
      .eq("portal_token", token).maybeSingle();
    const state = data ? linkState(data) : "used";
    if (data && (state === "ready" || state === "reset")) {
      found = { first: data.first_name ?? (data.full_name ?? "").split(" ")[0] ?? "", email: (data.email ?? "").trim().toLowerCase(), reset: state === "reset" };
    }
  }
  return <JoinForm token={token} found={found} />;
}
