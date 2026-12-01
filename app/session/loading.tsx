// Shown at once while app/session/page.tsx fetches the session on the server (v0.28.2): no blank screen.
import SessionLoading from "@/components/session/SessionLoading";

export default function Loading() {
  return <SessionLoading />;
}
