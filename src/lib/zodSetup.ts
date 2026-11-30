import { config } from "zod";

// Imported first by each page's entry: modules are evaluated in import order, so this runs before
// any other module can parse with Zod. Without `jitless`, Zod's first parse probes `new Function`,
// which the CSP blocks and reports as a violation even though Zod falls back.
config({ jitless: true });
