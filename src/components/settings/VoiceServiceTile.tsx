/** A service without a logo: its letter, as ProviderIcon draws one. */
export function VoiceServiceTile({ name }: { name: string }) {
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-sm font-bold" style={{ backgroundColor: "#94a3b822", color: "#94a3b8" }} aria-hidden="true">
      {name.charAt(0)}
    </span>
  );
}
