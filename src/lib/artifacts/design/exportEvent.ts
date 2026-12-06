/** Asks the open design editor to export from outside its canvas (the artifact's menu). */
export const DESIGN_EXPORT_EVENT = "nyxs:design-export";

export type DesignExportRequest = { artifactId: string; format: "png" | "pdf" | "project" };
