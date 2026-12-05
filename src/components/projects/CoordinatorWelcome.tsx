import { useEffect, useState } from "react";
import { ListChecks } from "lucide-react";
import { getSession } from "@/lib/auth";
import { useTranslations } from "@/lib/i18n";

/** The greeting at the top of a project's coordinator, written by the app (not the model), as
 *  Claude's: what the coordinator does, where the threads show, and a question to start. */
export function CoordinatorWelcome() {
  const t = useTranslations().projects.welcome;
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void getSession()
      .then((u) => { if (alive) setName(u?.name?.trim().split(/\s+/)[0] || null); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);
  return (
    <div className="mb-6 flex flex-col gap-3 text-[15px] leading-[1.6] text-text-100">
      <p>
        {name ? t.helloName.replace("{name}", name) : t.hello} {t.intro}
      </p>
      <p>
        {t.threadsBefore}
        <span className="inline-flex items-center gap-1 align-baseline text-accent">
          <ListChecks className="h-3.5 w-3.5 self-center" aria-hidden />
          {t.threadsLink}
        </span>
        {t.threadsAfter}
      </p>
      <p>{t.question}</p>
    </div>
  );
}
