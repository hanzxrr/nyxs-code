import { NightParticles } from "./NightParticles";
import "./night.css";

export function EclipseBackdrop() {
  return <div aria-hidden className="night-scene night-eclipse"><NightParticles /></div>;
}

export function ShrineBackdrop() {
  return <div aria-hidden className="night-scene night-shrine"><NightParticles /></div>;
}

export function CherryBackdrop() {
  return <div aria-hidden className="night-scene night-cherry"><NightParticles /></div>;
}
