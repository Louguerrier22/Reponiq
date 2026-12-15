function ripple(event: MouseEvent) {
  const button = event.target instanceof Element
    ? event.target.closest<HTMLElement>("button, [data-slot=button]") : null;
  if (!button || button.matches(":disabled, [aria-disabled=true]") ||
      !button.closest("[data-style]")?.hasAttribute("data-ripples") ||
      matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const rect = button.getBoundingClientRect();
  const ink = document.createElement("span");
  const style = getComputedStyle(button);
  ink.className = "reponiq-ripple";
  ink.setAttribute("aria-hidden", "true");
  Object.assign(ink.style, {
    left: rect.left + "px", top: rect.top + "px", width: rect.width + "px",
    height: rect.height + "px", color: style.color, borderRadius: style.borderRadius,
  });
  ink.style.setProperty("--diameter", 2 * Math.hypot(rect.width, rect.height) + "px");
  ink.style.setProperty("--x", (event.detail ? event.clientX - rect.left : rect.width / 2) + "px");
  ink.style.setProperty("--y", (event.detail ? event.clientY - rect.top : rect.height / 2) + "px");
  document.body.append(ink);
  setTimeout(() => ink.remove(), 450);
}

document.addEventListener("click", ripple, true);
if (import.meta.hot) import.meta.hot.dispose(() => document.removeEventListener("click", ripple, true));
