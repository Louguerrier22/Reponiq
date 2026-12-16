import {
  Check,
  Trash2,
  X,
  FileCode,
  GitBranch,
  Search,
} from "lucide-react";
import {
  useState,
  useRef,
  type CSSProperties,
} from "react";
import {
  effectsFor, sameTheme, styles, type Style,
  registryVariables,
  themeAttributes,
  themeVariables,
  type RegistryTheme,
  type Theme,
} from "../../lib/appearance";
import { Badge } from "../shadcn/badge";
import { Button as SampleButton } from "../shadcn/button";
import { Card } from "../shadcn/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../shadcn/dialog";
import { Button, Input, ToggleGroup } from "../ui";
import { VSCodePicker } from "./VSCodePicker";
import { convertVsCodeTheme } from "../../lib/vscodeTheme";
import "./theme-browser.css";

type Props = {
  theme: Theme;
  systemDark: boolean;
  busy?: boolean;
  onsave: (theme: Theme) => Promise<void>;
  oncontinue?: () => void;
};

const modes = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];
const sampleDefaults = Object.fromEntries(
  registryVariables
    .filter((key) => key.startsWith("--registry-"))
    .map((key) => [key, "initial"]),
);

function ThemePreview({
  theme,
  systemDark,
}: Pick<Props, "theme" | "systemDark">) {
  return (
    <section
      aria-label="Theme preview"
      className="theme-sample"
      {...themeAttributes(theme, systemDark)}
      style={{
        ...sampleDefaults,
        ...themeVariables(theme, systemDark),
      } as CSSProperties}
    >
      <div aria-hidden="true" className="theme-sample-header">
        <GitBranch size={16} /> <strong>main</strong>
        <div className="theme-sample-actions">
          <SampleButton asChild size="xs" variant="secondary">
            <span>Branches</span>
          </SampleButton>
          <SampleButton asChild size="xs">
            <span>Fetch</span>
          </SampleButton>
        </div>
      </div>
      <div aria-hidden="true" className="theme-sample-workspace">
        <div className="theme-sample-nav">
          <b>Changes</b>
          <span>History</span>
          <span>Stashes</span>
        </div>
        <Card className="theme-sample-file">
          <div className="theme-sample-file-header">
            <FileCode size={16} /> <strong>README.md</strong>
            <Badge variant="secondary">
              <Check size={12} /> Modified
            </Badge>
          </div>
          <code>
            <del>− Update notes</del>
            <ins>+ Update release notes</ins>
          </code>
        </Card>
      </div>
    </section>
  );
}

function SourceTag({ external }: { external: boolean }) {
  return <Badge variant="outline">{external ? "External" : "In app"}</Badge>;
}

function themeName(theme: Theme) {
  return (
    theme.imported?.name ??
    (theme.preset === "reponiq" ? "Reponiq" : "Custom Reponiq")
  );
}

function validatePreview(theme: RegistryTheme) {
  for (const palette of [theme.light, theme.dark]) {
    if (
      Object.entries(palette).some(
        ([key, value]) =>
          !CSS.supports(key === "radius" ? "border-radius" : "color", value),
      )
    ) {
      throw new Error(
        "This theme uses colors or measurements your app cannot display.",
      );
    }
  }
  return theme;
}

function ThemeBrowser({
  theme,
  systemDark,
  onsave,
  onclose,
}: Pick<Props, "theme" | "systemDark" | "onsave"> & { onclose: () => void }) {
  const [draft, setDraft] = useState(theme);
  const [source, setSource] = useState("local");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const effects = draft.effects ?? effectsFor("classic");
  const saved = draft.saved ?? [];
  const changed = !sameTheme(theme, draft);
  const [confirmClose, setConfirmClose] = useState(false);
  const { saved: _library, ...currentLook } = draft;
  const previousFocus = useRef<HTMLElement | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  function requestClose() {
    if (saving) return;
    if (changed || name.trim()) {
      previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setConfirmClose(true);
    } else onclose();
  }
  const patch = (changes: Partial<Theme>) => {
    setProblem("");
    setDraft(current => ({ ...current, ...changes }));
  };
  const customize = (changes: Partial<typeof effects>) => patch({ effects: { ...effects, ...changes } });
  const matches = (value: string) => value.toLowerCase().includes(query.trim().toLowerCase());
  const options = (Object.keys(styles) as Style[]).filter(key => matches(styles[key].label));
  const personal = saved.filter(item => matches(item.name));

  async function applyTheme() {
    setSaving(true);
    try {
      await onsave(draft);
      onclose();
    } catch (error) {
      setProblem(String(error));
      setSaving(false);
    }
  }

  function saveLook() {
    const label = name.trim();
    if (!label) return;
    if (saved.some(item => item.name.toLowerCase() === label.toLowerCase())) {
      setProblem("Choose a different name for this look.");
      return;
    }
    const { saved: _, ...snapshot } = draft;
    patch({ saved: [...saved, { name: label, theme: snapshot }] });
    setName("");
    setSource("local");
    setQuery("");
  }

  return (
    <DialogContent className="theme-browser" overlayClassName="theme-browser-overlay"
      onEscapeKeyDown={event => { event.preventDefault(); requestClose(); }}
      onInteractOutside={event => { event.preventDefault(); requestClose(); }} showCloseButton={false}>
      <Dialog open={confirmClose} onOpenChange={setConfirmClose}>
        <DialogContent className="theme-discard" overlayClassName="theme-discard-overlay"
          showCloseButton={false}
          onCloseAutoFocus={event => {
            event.preventDefault();
            const previous = previousFocus.current;
            if (previous?.isConnected && previous.closest(".theme-browser") && !previous.matches(":disabled")) previous.focus();
            else closeButton.current?.focus();
          }}
          onEscapeKeyDown={event => { event.preventDefault(); setConfirmClose(false); }}
          onInteractOutside={event => event.preventDefault()}>
          <DialogHeader>
            <DialogTitle>Discard theme changes?</DialogTitle>
            <DialogDescription>Only unapplied edits will be lost. Previously saved looks will stay as they were.</DialogDescription>
          </DialogHeader>
          <div className="theme-settings-actions">
            <Button variant="secondary" onClick={() => setConfirmClose(false)}>Keep editing</Button>
            <Button onClick={onclose}>Discard changes</Button>
          </div>
        </DialogContent>
      </Dialog>
      <DialogHeader className="theme-browser-header">
        <DialogTitle>Change theme</DialogTitle>
        <Button ref={closeButton} className="theme-close" disabled={saving} aria-label="Close" onClick={requestClose}><X size={16} /></Button>
        <DialogDescription>Pair a style with VS Code colours or keep the built-in palette.</DialogDescription>
      </DialogHeader>
      <div className="theme-browser-toolbar">
        <ToggleGroup label="Theme source" value={source} disabled={saving} onchange={value => { setLoading(false); setSource(value); }}
          options={[{ value: "local", label: "In app" }, { value: "vscode", label: "VS Code" }]} />
      </div>
      <fieldset disabled={saving} className="theme-browser-body">
        <section className="theme-browser-catalog" aria-label="Theme library">
          {source === "local" ? <>
            <div className="theme-browser-toolbar">
              <div className="theme-browser-search">
                <Search size={16} aria-hidden />
                <Input aria-label="Search styles" placeholder="Search styles" value={query} onValueChange={setQuery} />
              </div>
            </div>
            <div className="theme-browser-catalog-scroll">
              {options.map(key => <button type="button" key={key} className="look-row"
                aria-pressed={effects.style === key} onClick={() => patch({ effects: effectsFor(key) })}>
                <span className={"look-icon look-" + key} aria-hidden />
                <strong>{styles[key].label}</strong><small>{styles[key].detail}</small>
                {effects.style === key && <Check size={16} aria-hidden />}
              </button>)}
              {personal.length > 0 && <h4>Saved looks</h4>}
              {personal.map(item => <div className="saved-look" key={item.name}>
                <button type="button" className="look-row" aria-pressed={sameTheme(currentLook, item.theme)} onClick={() => {
                  setDraft({ ...item.theme, saved });
                  setProblem("");
                }}><strong>{item.name}</strong><small>{themeName(item.theme)}</small></button>
                <Button aria-label={"Remove " + item.name} onClick={() => patch({ saved: saved.filter(other => other !== item) })}>
                  <Trash2 size={15} />
                </Button>
              </div>)}
              {!options.length && !personal.length && <p role="status">No matching styles.</p>}
            </div>
          </> : <VSCodePicker active={draft.imported} onLoading={setLoading} choose={variant => {
            const imported = validatePreview(convertVsCodeTheme(variant, draft.imported));
            patch({ imported, mode: variant.mode, accent: null });
          }} />}
        </section>
        <section className="theme-browser-preview" aria-label="Selected theme">
          <div className="theme-preview-title"><h3>{themeName(draft)}</h3><Badge>{styles[effects.style].label}</Badge></div>
          <ToggleGroup label="Preview mode" options={modes} value={draft.mode}
            onchange={value => patch({ mode: value as Theme["mode"] })} />
          <ThemePreview theme={draft} systemDark={systemDark} />
          {draft.imported && <Button variant="secondary" disabled={loading} onClick={() => patch({ imported: undefined, accent: null })}>Use Reponiq colours</Button>}
          <details className="look-controls">
            <summary>Customise style</summary>
            {([
              ["accent", "Accent", ["lavender", "indigo", "teal", "rose"]],
              ["radius", "Corners", ["square", "soft", "rounded"]],
              ["density", "Spacing", ["compact", "comfortable"]],
              ["text_size", "Text size", ["standard", "large"]],
            ] as const).map(([key, label, values]) => <label key={key}>{label}
              <select value={draft[key] ?? ""} onChange={event => patch({ [key]: event.target.value || null })}>
                <option value="">Theme default</option>
                {values.map(value => <option key={value} value={value}>{value[0].toUpperCase()+value.slice(1)}</option>)}
              </select>
            </label>)}
            <label>Opacity {effects.opacity}%<input type="range" min="60" max="100" value={effects.opacity}
              onChange={event => customize({ opacity: event.target.valueAsNumber })} /></label>
            <label>Blur {effects.blur}px<input type="range" min="0" max="30" value={effects.blur} disabled={effects.opacity === 100}
              onChange={event => customize({ blur: event.target.valueAsNumber })} /></label>
            {effects.opacity === 100 && <small>Lower opacity to enable blur.</small>}
            {(["shadow","glow","motion","ripples"] as const).map(key => <label key={key}>
              {key[0].toUpperCase()+key.slice(1)}
              <input type="checkbox" checked={effects[key]} disabled={key === "ripples" && !effects.motion}
                onChange={event => customize({ [key]: event.target.checked })} />
            </label>)}
          </details>
          <div className="saved-look">
            <Input aria-label="Look name" placeholder="Name this look" maxLength={48} value={name} onValueChange={setName} />
            <Button variant="secondary" disabled={loading || !name.trim() || saved.length >= 24} onClick={saveLook}>Add look</Button>
          </div>
          {saved.length >= 24 && <small>Remove a saved look to add another.</small>}
        </section>
      </fieldset>
      <div className="theme-browser-footer">
        {problem ? <span role="alert">{problem}</span> : <small>Apply to save all changes.</small>}
        <Button variant="primary" disabled={!changed || saving || loading} onClick={() => void applyTheme()}>
          {saving ? "Applying…" : changed ? "Apply theme" : "Active theme"}
        </Button>
      </div>
    </DialogContent>
  );
}

export default function AppearanceEditor({
  theme,
  systemDark,
  busy,
  onsave,
  oncontinue,
}: Props) {
  const [open, setOpen] = useState(false);

  return (
    <div className="appearance-editor">
      <div className="theme-preview-title">
        <h3>{themeName(theme)}</h3>
        <Badge>{styles[theme.effects?.style ?? "classic"].label}</Badge>
        <SourceTag external={Boolean(theme.imported)} />
      </div>
      <ThemePreview theme={theme} systemDark={systemDark} />
      <div className="theme-settings-actions">
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button variant="secondary" disabled={busy}>
              Change theme
            </Button>
          </DialogTrigger>
          {open && (
            <ThemeBrowser
              theme={theme}
              systemDark={systemDark}
              onsave={onsave}
              onclose={() => setOpen(false)}
            />
          )}
        </Dialog>
        {oncontinue && (
          <Button variant="primary" disabled={busy} onClick={oncontinue}>
            Continue
          </Button>
        )}
      </div>
    </div>
  );
}
