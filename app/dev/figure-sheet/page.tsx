// Today's guide figure and the one drawn from moves, side by side (docs/LEENA_SKELETON.md, PR C), for the owner to
// compare. Not served in production.
import { notFound } from "next/navigation";
import FigureSheet from "./FigureSheet";

export default function FigureSheetPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <FigureSheet />;
}
