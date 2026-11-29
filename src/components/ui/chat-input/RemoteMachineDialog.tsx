import { useEffect, useState } from "react";
import { Loader2, Server } from "lucide-react";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { SettingSelect } from "@/components/settings/SettingSelect";
import { useTranslations } from "@/lib/i18n";
import { describeError, invoke } from "@/lib/ipc";
import {
    connectMachine,
    defaultMachineName,
    saveCommandHost,
    saveMachine,
    savedMachines,
    sshConfigHosts,
    useMachineStatus,
    wslDistros,
    wslHost,
} from "@/lib/remote";

const field = "w-full rounded-[6px] border border-bg-300 bg-bg-0 px-2.5 py-1.5 text-[13px] text-text-100 placeholder:text-text-500 focus:border-accent focus:outline-none";

type MachineKind = "ssh" | "wsl" | "command";

/** Adds a remote machine: one reached over SSH (the host as `ssh` takes it), a WSL distro on
 *  this PC, or one a command opens (`docker exec -i web`), with an optional name. It is saved
 *  once a connection to it works (which installs Nyxs' helper there). */
export function RemoteMachineDialog({ onClose, onAdded }: {
    onClose: () => void;
    onAdded: (host: string) => void;
}) {
    const tr = useTranslations();
    const t = tr.remote;
    const [kind, setKind] = useState<MachineKind>("ssh");
    const [host, setHost] = useState("");
    const [distro, setDistro] = useState("");
    const [distros, setDistros] = useState<string[] | null>(null);
    const [command, setCommand] = useState("");
    const [name, setName] = useState("");
    const [suggestions, setSuggestions] = useState<string[]>([]);
    const [busy, setBusy] = useState(false);
    const [connectingTo, setConnectingTo] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const status = useMachineStatus(busy ? connectingTo : null);

    useEffect(() => {
        let alive = true;
        const known = new Set(savedMachines().map((m) => m.host));
        void sshConfigHosts().then((list) => { if (alive) setSuggestions(list.filter((h) => !known.has(h))); });
        void wslDistros().then((list) => {
            if (!alive) return;
            const fresh = list.filter((d) => !known.has(wslHost(d)));
            setDistros(fresh);
            setDistro((d) => d || fresh[0] || "");
        });
        return () => { alive = false; };
    }, []);

    const ready = kind === "ssh" ? !!host.trim() : kind === "wsl" ? !!distro : !!command.trim();

    const connect = async () => {
        if (!ready) return;
        setBusy(true);
        setError(null);
        let target = kind === "ssh" ? host.trim() : kind === "wsl" ? wslHost(distro) : "";
        try {
            if (kind === "command") target = await saveCommandHost(name, command);
            setConnectingTo(target);
            await connectMachine(target);
            saveMachine({ host: target, name: name.trim() || defaultMachineName(target, t.wslLabel) });
            onAdded(target);
            onClose();
        } catch (e) {
            // A command that doesn't connect isn't kept.
            if (kind === "command" && target) void invoke("remote_command_host_remove", { host: target }).catch(() => {});
            setError(describeError(e, tr));
        } finally {
            setBusy(false);
            setConnectingTo(null);
        }
    };

    const kinds: { id: MachineKind; label: string; description: string }[] = [
        { id: "ssh", label: t.kindSsh, description: t.kindSshHint },
        ...(distros?.length || kind === "wsl" ? [{ id: "wsl" as const, label: t.kindWsl, description: t.kindWslHint }] : []),
        { id: "command", label: t.kindCommand, description: t.kindCommandHint },
    ];
    const shown = connectingTo ?? (kind === "wsl" ? distro : host.trim());

    return (
        <Dialog open onClose={onClose} stacked className="max-w-lg">
            <DialogHeader>
                <Server className="h-4 w-4 text-accent" />
                <DialogTitle>{t.addTitle}</DialogTitle>
            </DialogHeader>
            <form
                className="space-y-3 px-4 pb-2"
                onSubmit={(e) => { e.preventDefault(); void connect(); }}
            >
                <div>
                    <span className="mb-1 block text-[12.5px] text-text-300">{t.kind}</span>
                    <SettingSelect<MachineKind>
                        ariaLabel={t.kind}
                        value={kind}
                        options={kinds}
                        onChange={(k) => { setKind(k); setError(null); }}
                        align="left"
                        pill
                    />
                </div>
                {kind === "ssh" && (
                    <>
                        <label className="block">
                            <span className="mb-1 block text-[12.5px] text-text-300">{t.host}</span>
                            <input
                                value={host}
                                onChange={(e) => setHost(e.target.value)}
                                placeholder={t.hostPlaceholder}
                                spellCheck={false}
                                autoCapitalize="off"
                                autoCorrect="off"
                                className={`${field} font-mono`}
                            />
                            <span className="mt-1 block text-[12px] text-text-400">{t.hostHint}</span>
                        </label>
                        {suggestions.length > 0 && (
                            <div>
                                <span className="mb-1 block text-[12px] text-text-400">{t.fromConfig}</span>
                                <div className="flex flex-wrap gap-1">
                                    {suggestions.map((h) => (
                                        <button
                                            key={h}
                                            type="button"
                                            onClick={() => setHost(h)}
                                            className={`rounded-[6px] border px-2 py-0.5 font-mono text-[12px] transition-colors ${host === h ? "border-accent text-text-100" : "border-bg-300 text-text-300 hover:bg-bg-200 hover:text-text-100"}`}
                                        >
                                            {h}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </>
                )}
                {kind === "wsl" && (
                    <div>
                        <span className="mb-1 block text-[12.5px] text-text-300">{t.distro}</span>
                        {distros?.length ? (
                            <SettingSelect<string>
                                ariaLabel={t.distro}
                                value={distro}
                                options={distros.map((d) => ({ id: d, label: d }))}
                                onChange={setDistro}
                                align="left"
                                pill
                            />
                        ) : (
                            <span className="block text-[12px] text-text-400">{t.noDistros}</span>
                        )}
                    </div>
                )}
                {kind === "command" && (
                    <label className="block">
                        <span className="mb-1 block text-[12.5px] text-text-300">{t.command}</span>
                        <input
                            value={command}
                            onChange={(e) => setCommand(e.target.value)}
                            placeholder={t.commandPlaceholder}
                            spellCheck={false}
                            autoCapitalize="off"
                            autoCorrect="off"
                            className={`${field} font-mono`}
                        />
                        <span className="mt-1 block text-[12px] text-text-400">{t.commandHint}</span>
                    </label>
                )}
                <label className="block">
                    <span className="mb-1 block text-[12.5px] text-text-300">{t.name}</span>
                    <input
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={kind === "wsl" && distro ? t.wslLabel.replace("{distro}", distro) : t.namePlaceholder}
                        className={field}
                    />
                </label>
                {busy && (
                    <div className="flex items-center gap-2 text-[12.5px] text-text-300">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        {(status.state === "installing" ? t.installing : t.connecting).replace("{host}", shown)}
                    </div>
                )}
                {error && (
                    <div className="whitespace-pre-wrap rounded-[6px] border border-red-500/30 bg-red-500/10 px-2.5 py-2 text-[12.5px] text-red-500">
                        {error}
                    </div>
                )}
                <button type="submit" hidden />
            </form>
            <DialogFooter>
                <Button variant="ghost" onClick={onClose}>{t.cancel}</Button>
                <Button variant="primary" disabled={!ready || busy} onClick={() => void connect()}>
                    {t.connect}
                </Button>
            </DialogFooter>
        </Dialog>
    );
}
