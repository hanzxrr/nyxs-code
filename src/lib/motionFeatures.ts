// Motion's animation and layout engine, loaded once the app has mounted (MotionFeatures.tsx).
// Its `m` components and AnimatePresence stay in the start bundle and pick it up when it arrives.
export { domMax as default } from "motion/react";
