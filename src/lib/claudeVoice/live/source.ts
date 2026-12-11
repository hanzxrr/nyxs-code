/** The call's engine, bundled for the call's page (page.ts runs only there). */
export async function loadLiveEngineSource(): Promise<string> {
  return (await import("./page.ts?page-script")).default;
}
