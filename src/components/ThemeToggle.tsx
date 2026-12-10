import { useState } from "react";
import { currentTheme, setTheme, type Theme } from "../theme";
import { Icon } from "./Icons";

/** Light/dark switch. labelled shows the words, for the sidebar. */
export function ThemeToggle({ labelled = false }: { labelled?: boolean }) {
  const [theme, set] = useState<Theme>(currentTheme);
  const next: Theme = theme === "dark" ? "light" : "dark";
  const label = next === "dark" ? "Dark mode" : "Light mode";
  return (
    <button type="button" className={labelled ? "navlink themebtn" : "iconbtn themebtn"} aria-label={`Switch to ${label.toLowerCase()}`} title={label}
      onClick={() => { setTheme(next); set(next); }}>
      <Icon name={next === "dark" ? "moon" : "sun"} size={20} />{labelled && <span className="lbl">{label}</span>}
    </button>
  );
}
