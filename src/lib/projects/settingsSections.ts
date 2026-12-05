/** The sections of a project's settings, in Claude's order. */
export const PROJECT_SETTINGS_SECTIONS = ["general", "memory", "environment", "usage", "advanced"] as const;
export type ProjectSettingsSection = (typeof PROJECT_SETTINGS_SECTIONS)[number];
