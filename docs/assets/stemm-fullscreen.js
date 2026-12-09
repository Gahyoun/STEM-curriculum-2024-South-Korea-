// Adapted from the owner's STEMM Topic Atlas:
// https://github.com/Gahyoun/korea-stemm-topic-atlas/tree/cfd22e9c4553cc873311c39b2d46f39069ed2c3a/docs/citation-waves/stemm-fullscreen.js
// Keep the live chart in place so its selections, zoom and keyboard handlers survive.
export function enableMapFullscreen(surface, button, label, ko = true) {
  let mode = "";
  let busy = false;
  let scrollBefore = 0;
  let outside = [];
  const listeners = new AbortController();
  const options = {signal: listeners.signal};

  function updateButton() {
    button.type = "button";
    button.classList.add("atlas-fullscreen-button");
    const action = ko ? (mode ? "전체화면 닫기" : "전체화면") : (mode ? "Exit full screen" : "Full screen");
    button.textContent = action;
    button.setAttribute("aria-label", label + " " + action);
    button.setAttribute("aria-pressed", String(Boolean(mode)));
  }

  function restore() {
    if (!mode) return;
    if (mode === "window") {
      for (const sibling of outside) sibling.inert = false;
      outside = [];
      document.documentElement.classList.remove("atlas-has-window-map");
    }
    mode = "";
    surface.classList.remove("atlas-map-fullscreen", "atlas-window-map");
    updateButton();
    window.scrollTo({top: scrollBefore, behavior: "instant"});
    button.focus({preventScroll: true});
  }

  function enterWindow() {
    for (let child = surface; child.parentElement && child !== document.body; child = child.parentElement) {
      for (const sibling of child.parentElement.children) {
        if (sibling !== child && sibling instanceof HTMLElement && !sibling.inert) {
          sibling.inert = true;
          outside.push(sibling);
        }
      }
    }
    document.documentElement.classList.add("atlas-has-window-map");
    surface.classList.add("atlas-window-map");
    mode = "window";
  }

  async function toggle() {
    if (busy) return;
    if (mode === "window") {
      restore();
      return;
    }
    busy = true;
    try {
      if (mode === "native") {
        await document.exitFullscreen();
        return;
      }
      scrollBefore = window.scrollY;
      if (document.fullscreenEnabled && surface.requestFullscreen) {
        try {
          await surface.requestFullscreen();
          mode = "native";
        } catch {
          enterWindow();
        }
      } else {
        enterWindow();
      }
      surface.classList.add("atlas-map-fullscreen");
      updateButton();
      const canvas = surface.querySelector(".sg-plot, .gy-board");
      if (canvas) surface.scrollTop += canvas.getBoundingClientRect().top - surface.getBoundingClientRect().top - 55;
      button.focus({preventScroll: true});
    } finally {
      busy = false;
    }
  }

  updateButton();
  button.addEventListener("click", toggle, options);
  document.addEventListener("fullscreenchange", () => {
    if (mode === "native" && document.fullscreenElement !== surface) restore();
  }, options);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && mode === "window" && !event.defaultPrevented) {
      event.preventDefault();
      restore();
    }
  }, options);
  return () => {
    if (mode === "native" && document.fullscreenElement === surface) document.exitFullscreen();
    restore();
    listeners.abort();
  };
}
