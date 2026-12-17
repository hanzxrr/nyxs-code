import "./ink.css";
import { InkLeaves } from "./InkLeaves";

export default function InkBackdrop() {
  return (
    <div aria-hidden className="ink-landscape pointer-events-none fixed inset-0 -z-10">
      <InkLeaves />
    </div>
  );
}
