import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { applyStoredTheme } from "./theme";
import "./fonts.css";
import "./styles.css";
import "./landing-theme.css";
import "./admin.css";
import "./tokens.css";
import "./calm.css";

document.documentElement.classList.add("js");
applyStoredTheme();
const root = document.getElementById("root");
if (!root) throw new Error("Root element not found");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
