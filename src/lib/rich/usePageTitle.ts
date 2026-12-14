import { useEffect, useState } from "react";
import { siteName } from "./links";
import { pageInfo } from "./pageInfo";

/** What to call a page: the title the reply gave it, else its own (read once `wanted`), else its site. */
export function usePageTitle(url: string, given: string | undefined, wanted = true): string {
  const [own, setOwn] = useState<string>();
  useEffect(() => {
    if (given || !wanted) return;
    let alive = true;
    void pageInfo(url).then((p) => alive && setOwn(p.title));
    return () => {
      alive = false;
    };
  }, [url, given, wanted]);
  return given || own || siteName(url);
}
