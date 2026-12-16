import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { invoke } from "../../lib/diagnostics";
import type { RegistryTheme } from "../../lib/appearance";
import { matchesVariant, hasWorkbenchColors, parseVsCodeTheme, type VsCodeTheme } from "../../lib/vscodeTheme";
import { Button, Input } from "../ui";

type Extension = { id: string; name: string; description: string };
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

export function VSCodePicker({ choose, onLoading, active }: { active?: RegistryTheme; onLoading: (busy: boolean) => void; choose: (variant: VsCodeTheme) => void }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [searching, setSearching] = useState(false);
  const searchRequest = useRef(0);
  const [rows, setRows] = useState<Extension[]>();
  const [problem, setProblem] = useState("");
  const [variants, setVariants] = useState<VsCodeTheme[]>([]);
  const [selected, setSelected] = useState("");
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const request = useRef(0);

  useEffect(() => () => { request.current++; searchRequest.current++; }, []);

  async function search(nextPage: number) {
    reset();
    const ticket = ++searchRequest.current;
    setPage(nextPage);
    setProblem("");
    setRows(undefined);
    setSearching(true);
    try {
      const items = await invoke<Extension[]>("search_vscode_themes", { query: query.trim(), page: nextPage });
      if (ticket === searchRequest.current) setRows(items);
    } catch (reason) {
      if (ticket === searchRequest.current) setProblem(message(reason));
    } finally {
      if (ticket === searchRequest.current) setSearching(false);
    }
  }

  function reset() {
    request.current++;
    setVariants([]);
    setSelected("");
    setError("");
    onLoading(false);
    setPending("");
  }

  async function load(id: string, file?: File) {
    reset();
    const ticket = request.current;
    setPending(id);
    onLoading(true);
    try {
      if (file && file.size > 512 * 1024) throw new Error("Choose a theme up to 512 KB.");
      const choices = file ? [parseVsCodeTheme(await file.text(), file.name)]
        : (await invoke<VsCodeTheme[]>("load_vscode_themes", { id }))
          .filter(variant => hasWorkbenchColors(variant.colors));
      if (ticket !== request.current) return;
      if (!choices.length) throw new Error("This extension has no supported colour themes.");
      setVariants(choices);
      setSelected(id);
      if (choices.length === 1) choose(choices[0]);
    } catch (reason) {
      if (ticket === request.current) setError(message(reason));
    } finally {
      if (ticket === request.current) { setPending(""); onLoading(false); }
    }
  }

  const file = useRef<HTMLInputElement>(null);
  return <>
    <form className="theme-browser-toolbar" onSubmit={event => { event.preventDefault(); void search(0); }}>
      <div className="theme-browser-search">
        <Search size={16} aria-hidden />
        <Input aria-label="Search Open VSX" placeholder="Search Open VSX" value={query}
          onValueChange={value => {
            reset();
            searchRequest.current++;
            setSearching(false);
            setRows(undefined);
            setProblem("");
            setPage(0);
            setQuery(value);
          }} />
      </div>
      <Button type="submit" variant="secondary" disabled={searching}>Search</Button>
      </form>
      <p className="theme-privacy">Search sends your query to Open VSX. Selecting a result downloads its theme package.</p>
      <div className="theme-import">
      <input hidden ref={file} type="file" accept=".json,.jsonc" onChange={event => {
        const item = event.target.files?.[0];
        event.target.value = "";
        if (item) void load(item.name, item);
      }} />
      <Button variant="secondary" onClick={() => file.current?.click()}>Import JSON</Button><small>Local file · up to 512 KB</small>
    </div>
    <div className="theme-browser-catalog-scroll" key={page + query + selected}>
      {pending && <p role="status">Loading {pending}…</p>}
      {error && <p role="alert">{error}</p>}
      {variants.length ? <>
        <Button variant="secondary" onClick={reset}>Back to results</Button>
        <p className="theme-source">{selected}</p>
        {variants.map((item, index) => <button type="button" className="look-row" key={index}
          aria-pressed={matchesVariant(item, active)}
          onClick={() => { try { choose(item); setError(""); } catch (reason) { setError(message(reason)); } }}>
          <strong>{item.name}</strong><small>{item.mode}</small>
        </button>)}
      </> : problem ? <div role="alert">{problem} <Button onClick={() => void search(page)}>Retry</Button></div>
        : searching ? <p role="status">Searching Open VSX…</p>
        : !rows ? <p className="theme-hint">Search by name or leave the field empty to browse all themes.</p>
        : !rows.length ? <p role="status">No themes found. Try another search.</p>
        : rows.map(item => <button className="look-row" key={item.id} type="button"
            onClick={() => void load(item.id)} disabled={pending === item.id}>
          <strong>{item.name}</strong><small>{item.id}</small>
        </button>)}
    </div>
    {!variants.length && (rows || page > 0) && <nav className="theme-browser-pagination" aria-label="VS Code theme pages">
      <Button variant="secondary" disabled={!page} onClick={() => { void search(page-1); }}><ChevronLeft size={14}/>Previous</Button>
      <span>{page+1}</span>
      <Button variant="secondary" disabled={!rows || rows.length < 12} onClick={() => { void search(page+1); }}>Next<ChevronRight size={14}/></Button>
    </nav>}
  </>;
}
