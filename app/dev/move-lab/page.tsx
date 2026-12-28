// The move lab on its own, for the browser test (scripts/move-lab-check.cjs): Coach Lab needs a signed-in physio.
// Not served in production.
import { notFound } from "next/navigation";
import MoveLab from "@/components/admin/MoveLab";

export default function MoveLabDevPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <main style={{ padding: 24, maxWidth: 1100, margin: "0 auto" }}><MoveLab /></main>;
}
